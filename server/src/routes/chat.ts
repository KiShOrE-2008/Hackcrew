/*
 * Team chat: one room per hackathon team and one per project, open to whoever is on it right now. Pages ask for
 * what changed every few seconds, since Vercel cannot keep a connection open to each browser. A live service
 * (Ably) could later say "something is new" and the page would make the same request sooner.
 */
import { Router } from 'express';
import { ObjectId } from 'mongodb';
import { z } from 'zod';
import { collections } from '../db.js';
import { currentUserId, requireUser } from '../auth-middleware.js';
import { accessFilter, type ChatMessageDoc } from '../models.js';
import { hit, tooMany } from '../rate-limit.js';
import { notify } from '../push.js';
import { changeTasks } from '../hackathon-tasks.js';
import { addCard } from './project-board.js';
import { taskCreateSchema } from './project-shared.js';
import { mentionedIn, parentFor, teamOf, type Parent } from './comments.js';
import type { ChatMessage } from '../../../client/src/lib/types.js';

export const chatRouter = Router();
chatRouter.use(requireUser('Sign in to chat with your team.'));

const NOT_FOUND = 'Not found, or you are not on this team.';
const PAGE = 50;
const MAX_CHANGES = 200;
const MINUTE = 60 * 1000;
const KEEP_MS = 365 * 24 * 60 * MINUTE;
const EDIT_MS = 15 * MINUTE;
// Asks again for the last few seconds, so a message saved while another server was answering is never missed
const OVERLAP_MS = 5000;
// Someone with the chat open is not notified; "seen" is written at most this often
const SEEN_EVERY_MS = 30 * 1000;
const AWAY_AFTER_MS = 75 * 1000;
const NOTIFY_EVERY_MS = 5 * MINUTE;
const UNREAD_DAYS = 30;
const SEND_LIMIT = { name: 'chat-send', max: 20, windowMs: MINUTE };
const textSchema = z.object({ text: z.string().trim().min(1, 'Write a message first.').max(2000, 'Keep messages under 2,000 characters.') });

const toView = (m: ChatMessageDoc, viewer: ObjectId): ChatMessage => ({
  id: m._id.toHexString(),
  authorId: m.authorId.toHexString(),
  authorName: m.authorName,
  text: m.deletedAt ? '' : m.text,
  createdAt: m.createdAt.toISOString(),
  edited: Boolean(m.editedAt),
  deleted: Boolean(m.deletedAt),
  mine: m.authorId.equals(viewer),
});

// Unread messages in every room of the signed-in person, by hackathon or project id
chatRouter.get('/unread', async (_req, res) => {
  const viewer = currentUserId(res);
  const { hackathons, projects, chatMessages, chatReads } = await collections();
  const only = { projection: { _id: 1 } };
  const [hs, ps, reads] = await Promise.all([
    hackathons.find(accessFilter(viewer), only).toArray(),
    projects.find(accessFilter(viewer), only).toArray(),
    chatReads.find({ userId: viewer }).toArray(),
  ]);
  const readAt = new Map(reads.map((r) => [r.parentId.toHexString(), r.readAt]));
  const oldest = new Date(Date.now() - UNREAD_DAYS * 24 * 60 * MINUTE);
  const rooms = [...hs, ...ps].map((d) => ({ parentId: d._id, createdAt: { $gt: readAt.get(d._id.toHexString()) ?? oldest } }));
  const counts = rooms.length
    ? await chatMessages
        .aggregate<{ _id: ObjectId; n: number; kind: 'hackathon' | 'project' }>([
          { $match: { $or: rooms, authorId: { $ne: viewer }, deletedAt: { $exists: false } } },
          { $group: { _id: '$parentId', n: { $sum: 1 }, kind: { $first: '$kind' } } },
        ])
        .toArray()
    : [];
  res.json({ rooms: counts.map((c) => ({ id: c._id.toHexString(), kind: c.kind, count: c.n })) });
});

/*
 * A room's messages, oldest first. Plain: the latest page. ?before=<id>: the page before that message.
 * ?since=<time>: everything sent, edited or deleted since then; send back the "next" time from the last answer.
 * ?here=1 says the person has the chat in front of them, which marks it read and holds back notifications
 */
chatRouter.get('/:kind/:id', async (req, res) => {
  const parent = await parentFor(req.params.kind, req.params.id, res);
  if (!parent) {
    res.status(404).json({ error: NOT_FOUND });
    return;
  }
  const viewer = currentUserId(res);
  const now = new Date();
  const { chatMessages, chatReads } = await collections();
  const parentId = parent.doc._id;
  const since = typeof req.query.since === 'string' ? new Date(req.query.since) : null;
  const before = typeof req.query.before === 'string' && ObjectId.isValid(req.query.before) ? new ObjectId(req.query.before) : null;

  let docs: ChatMessageDoc[];
  if (since && !Number.isNaN(since.getTime())) {
    docs = await chatMessages.find({ parentId, updatedAt: { $gte: since } }).sort({ updatedAt: 1 }).limit(MAX_CHANGES).toArray();
  } else {
    docs = (
      await chatMessages
        .find({ parentId, ...(before ? { _id: { $lt: before } } : {}) })
        .sort({ _id: -1 })
        .limit(PAGE)
        .toArray()
    ).reverse();
  }
  // A full batch of changes: carry on from its last one instead of skipping the rest
  const next = since && docs.length === MAX_CHANGES ? docs[docs.length - 1].updatedAt : new Date(now.getTime() - OVERLAP_MS);

  if (req.query.here === '1' && !before) {
    // Written when something new arrived, and otherwise only every so often
    const news = docs.some((d) => !d.authorId.equals(viewer));
    const stale = new Date(now.getTime() - SEEN_EVERY_MS);
    const mine = { userId: viewer, parentId };
    const row = await chatReads.findOne(mine);
    if (!row?.seenAt || row.seenAt < stale || (news && docs.some((d) => !row.readAt || d.createdAt > row.readAt))) {
      await chatReads.updateOne(mine, { $set: { readAt: now, seenAt: now } }, { upsert: true });
    }
  }
  res.json({ messages: docs.map((m) => toView(m, viewer)), next: next.toISOString(), more: !since && docs.length === PAGE });
});

/** Tells teammates: always when mentioned, otherwise only those away from the chat, at most once every few minutes */
async function tellTeam(parent: Parent, message: ChatMessageDoc, mentions: ObjectId[]) {
  const { chatReads } = await collections();
  const now = Date.now();
  const others = teamOf(parent).filter((id) => !id.equals(message.authorId) && !mentions.some((m) => m.equals(id)));
  const away: ObjectId[] = [];
  for (const userId of others) {
    const key = { userId, parentId: parent.doc._id };
    // One row per person and room (see db.ts), so of two messages at once only the first claims the notification
    await chatReads.updateOne(key, { $setOnInsert: { ...key } }, { upsert: true }).catch(() => undefined);
    const claimed = await chatReads.updateOne(
      {
        ...key,
        $and: [
          { $or: [{ seenAt: { $exists: false } }, { seenAt: { $lt: new Date(now - AWAY_AFTER_MS) } }] },
          { $or: [{ notifiedAt: { $exists: false } }, { notifiedAt: { $lt: new Date(now - NOTIFY_EVERY_MS) } }] },
        ],
      },
      { $set: { notifiedAt: new Date(now) } }
    );
    if (claimed.modifiedCount) away.push(userId);
  }
  const id = parent.doc._id.toHexString();
  const base = {
    topic: 'chat' as const,
    body: message.text.slice(0, 160),
    url: `${parent.kind === 'hackathon' ? `/dashboard/hackathons/${id}` : `/projects/${id}`}?chat=1`,
    tag: `chat-${id}`,
  };
  await Promise.all([
    mentions.length ? notify(mentions, { ...base, title: `${message.authorName} mentioned you in ${parent.doc.title}` }) : null,
    away.length ? notify(away, { ...base, title: `${message.authorName} in ${parent.doc.title}` }) : null,
  ]);
}

chatRouter.post('/:kind/:id', async (req, res) => {
  const parsed = textSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0].message });
    return;
  }
  const parent = await parentFor(req.params.kind, req.params.id, res);
  if (!parent) {
    res.status(404).json({ error: NOT_FOUND });
    return;
  }
  const viewer = currentUserId(res);
  const { allowed, retryAfter } = await hit(SEND_LIMIT, viewer.toHexString());
  if (!allowed) {
    tooMany(res, retryAfter, 'That is a lot of messages at once');
    return;
  }
  const { users, chatMessages } = await collections();
  const people = await users.find({ _id: { $in: teamOf(parent) } }, { projection: { name: 1, handle: 1, expiresAt: 1 } }).toArray();
  const me = people.find((p) => p._id.equals(viewer));
  const now = new Date();
  const message: ChatMessageDoc = {
    _id: new ObjectId(),
    kind: parent.kind,
    parentId: parent.doc._id,
    authorId: viewer,
    authorName: me?.name ?? 'Someone',
    text: parsed.data.text,
    createdAt: now,
    updatedAt: now,
    expiresAt: me?.expiresAt ?? new Date(now.getTime() + KEEP_MS),
  };
  await chatMessages.insertOne(message);
  await tellTeam(parent, message, mentionedIn(message.text, people, viewer));
  res.status(201).json({ message: toView(message, viewer) });
});

// A message becomes a task of the hackathon, or a card of the project
chatRouter.post('/:kind/:id/:messageId/task', async (req, res) => {
  const parent = await parentFor(req.params.kind, req.params.id, res);
  const { chatMessages, users } = await collections();
  const message =
    parent && ObjectId.isValid(req.params.messageId)
      ? await chatMessages.findOne({ _id: new ObjectId(req.params.messageId), parentId: parent.doc._id, deletedAt: { $exists: false } })
      : null;
  if (!parent || !message) {
    res.status(404).json({ error: NOT_FOUND });
    return;
  }
  const viewer = currentUserId(res);
  const title = message.text.replace(/\s+/g, ' ').trim().slice(0, 300);
  const filter = { _id: parent.doc._id, ...accessFilter(viewer) };
  if (parent.kind === 'hackathon') {
    const task = { id: `t-${new ObjectId().toHexString()}`, title, completed: false, weight: 1, assigneeId: null, assigneeName: 'Unassigned', assigneeAvatar: '', dueDate: null };
    const result = await changeTasks(filter, viewer, (h) => (h.tasks.length >= 500 ? 'A hackathon can have up to 500 tasks.' : [...h.tasks, task]));
    if (typeof result === 'string' || 'stopped' in result) {
      res.status(409).json({ error: typeof result === 'object' ? result.stopped : 'Could not add the task. Try again.' });
      return;
    }
  } else {
    const me = await users.findOne({ _id: viewer }, { projection: { name: 1 } });
    const result = await addCard(filter, { _id: viewer, name: me?.name ?? 'Someone' }, taskCreateSchema.parse({ title }));
    if ('error' in result) {
      res.status(409).json({ error: result.error });
      return;
    }
  }
  res.status(201).json({ title });
});

// Fix your own message in the first minutes
chatRouter.patch('/:kind/:id/:messageId', async (req, res) => {
  const parsed = textSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0].message });
    return;
  }
  const parent = await parentFor(req.params.kind, req.params.id, res);
  const now = new Date();
  const { chatMessages } = await collections();
  const updated =
    parent && ObjectId.isValid(req.params.messageId)
      ? await chatMessages.findOneAndUpdate(
          {
            _id: new ObjectId(req.params.messageId),
            parentId: parent.doc._id,
            authorId: currentUserId(res),
            deletedAt: { $exists: false },
            createdAt: { $gt: new Date(now.getTime() - EDIT_MS) },
          },
          { $set: { text: parsed.data.text, editedAt: now, updatedAt: now } },
          { returnDocument: 'after' }
        )
      : null;
  if (!updated) {
    res.status(404).json({ error: 'You can edit your own messages for 15 minutes.' });
    return;
  }
  res.json({ message: toView(updated, currentUserId(res)) });
});

// Delete your own message; the team lead can delete anyone's. The text is erased, not just hidden
chatRouter.delete('/:kind/:id/:messageId', async (req, res) => {
  const parent = await parentFor(req.params.kind, req.params.id, res);
  const viewer = currentUserId(res);
  const now = new Date();
  const { chatMessages } = await collections();
  const updated =
    parent && ObjectId.isValid(req.params.messageId)
      ? await chatMessages.findOneAndUpdate(
          { _id: new ObjectId(req.params.messageId), parentId: parent.doc._id, ...(parent.doc.ownerId.equals(viewer) ? {} : { authorId: viewer }) },
          { $set: { text: '', deletedAt: now, updatedAt: now } },
          { returnDocument: 'after' }
        )
      : null;
  if (!updated) {
    res.status(404).json({ error: 'You can delete only your own messages.' });
    return;
  }
  res.json({ message: toView(updated, viewer) });
});
