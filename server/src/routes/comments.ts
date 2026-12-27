/*
 * Comments on hackathon tasks and project cards: short threads for the small questions that don't need a chat.
 * Everyone on the hackathon's team or the project can read and write them. "@username" mentions a teammate, who
 * gets a notification. Comments are plain text; the page turns links into links.
 */
import { Router, type Response } from 'express';
import { ObjectId } from 'mongodb';
import { z } from 'zod';
import { collections } from '../db.js';
import { currentUserId, requireUser } from '../auth-middleware.js';
import { accessFilter, type CommentDoc, type HackathonDoc, type ProjectDoc } from '../models.js';
import { notify } from '../push.js';
import type { CommentView } from '../../../client/src/lib/types.js';

export const commentsRouter = Router();
commentsRouter.use(requireUser('Sign in to read comments.'));

const NOT_FOUND = 'Not found, or you are not on this team.';
const MAX_THREAD = 200;
const kindSchema = z.enum(['hackathon', 'project']);
const textSchema = z.object({ text: z.string().trim().min(1, 'Write something first.').max(2000, 'Keep comments under 2,000 characters.') });

export type Parent = { kind: 'hackathon'; doc: HackathonDoc } | { kind: 'project'; doc: ProjectDoc };

/** The hackathon or project, if the signed-in user is on its team */
export async function parentFor(kind: string, id: string, res: Response): Promise<Parent | null> {
  const k = kindSchema.safeParse(kind);
  if (!k.success || !ObjectId.isValid(id)) return null;
  const filter = { _id: new ObjectId(id), ...accessFilter(currentUserId(res)) };
  const { hackathons, projects } = await collections();
  if (k.data === 'hackathon') {
    const doc = await hackathons.findOne(filter);
    return doc && { kind: 'hackathon', doc };
  }
  const doc = await projects.findOne(filter);
  return doc && { kind: 'project', doc };
}

const itemsOf = (p: Parent) => new Map<string, string>((p.doc.tasks as { id: string; title: string }[]).map((t) => [t.id, t.title]));
export const teamOf = (p: Parent) => [p.doc.ownerId, ...(p.doc.memberIds ?? [])];

/** The teammates a text names with @username, other than its author */
export function mentionedIn(text: string, people: { _id: ObjectId; handle?: string }[], author: ObjectId) {
  const named = new Set([...text.matchAll(/(?:^|[^\w@])@([a-z0-9_-]{3,30})/gi)].map((m) => m[1].toLowerCase()));
  return people.filter((p) => p.handle && named.has(p.handle.toLowerCase()) && !p._id.equals(author)).map((p) => p._id);
}

const toView = (c: CommentDoc, viewer: ObjectId): CommentView => ({
  id: c._id.toHexString(),
  authorId: c.authorId.toHexString(),
  authorName: c.authorName,
  text: c.text,
  mentions: c.mentions.map((m) => m.toHexString()),
  createdAt: c.createdAt.toISOString(),
  mine: c.authorId.equals(viewer),
});

// How many comments each task or card has, for the counts on the list
commentsRouter.get('/:kind/:id/counts', async (req, res) => {
  const parent = await parentFor(req.params.kind, req.params.id, res);
  if (!parent) {
    res.status(404).json({ error: NOT_FOUND });
    return;
  }
  const { comments } = await collections();
  const rows = await comments
    .aggregate<{ _id: string; n: number }>([{ $match: { parentId: parent.doc._id } }, { $group: { _id: '$itemId', n: { $sum: 1 } } }])
    .toArray();
  res.json({ counts: Object.fromEntries(rows.map((r) => [r._id, r.n])) });
});

// One task's or card's thread, oldest first
commentsRouter.get('/:kind/:id/:itemId', async (req, res) => {
  const parent = await parentFor(req.params.kind, req.params.id, res);
  if (!parent || !itemsOf(parent).has(req.params.itemId)) {
    res.status(404).json({ error: NOT_FOUND });
    return;
  }
  const { comments } = await collections();
  const docs = await comments
    .find({ parentId: parent.doc._id, itemId: req.params.itemId })
    .sort({ _id: -1 })
    .limit(MAX_THREAD)
    .toArray();
  const viewer = currentUserId(res);
  res.json({ comments: docs.reverse().map((c) => toView(c, viewer)) });
});

commentsRouter.post('/:kind/:id/:itemId', async (req, res) => {
  const parsed = textSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0].message });
    return;
  }
  const parent = await parentFor(req.params.kind, req.params.id, res);
  const title = parent && itemsOf(parent).get(req.params.itemId);
  if (!parent || !title) {
    res.status(404).json({ error: NOT_FOUND });
    return;
  }
  const viewer = currentUserId(res);
  const { users, comments } = await collections();
  const team = teamOf(parent);
  const people = await users.find({ _id: { $in: team } }, { projection: { name: 1, handle: 1, expiresAt: 1 } }).toArray();
  const me = people.find((p) => p._id.equals(viewer));
  const mentions = mentionedIn(parsed.data.text, people, viewer);

  const doc: CommentDoc = {
    _id: new ObjectId(),
    kind: parent.kind,
    parentId: parent.doc._id,
    itemId: req.params.itemId,
    authorId: viewer,
    authorName: me?.name ?? 'Someone',
    text: parsed.data.text,
    mentions,
    createdAt: new Date(),
    ...(me?.expiresAt ? { expiresAt: me.expiresAt } : {}),
  };
  await comments.insertOne(doc);

  if (mentions.length) {
    const page = parent.kind === 'hackathon' ? `/dashboard/hackathons/${parent.doc._id.toHexString()}` : `/projects/${parent.doc._id.toHexString()}`;
    await notify(mentions, {
      topic: 'tasks',
      title: `${doc.authorName} mentioned you`,
      body: `On “${title.length > 60 ? `${title.slice(0, 57)}…` : title}”: ${doc.text.slice(0, 120)}`,
      url: `${page}?comments=${encodeURIComponent(doc.itemId)}`,
      tag: `comment-${doc.itemId}`,
    });
  }
  res.status(201).json({ comment: toView(doc, viewer) });
});

// Delete your own comment
commentsRouter.delete('/:commentId', async (req, res) => {
  if (!ObjectId.isValid(req.params.commentId)) {
    res.status(404).json({ error: NOT_FOUND });
    return;
  }
  const { comments } = await collections();
  const done = await comments.deleteOne({ _id: new ObjectId(req.params.commentId), authorId: currentUserId(res) });
  if (!done.deletedCount) {
    res.status(404).json({ error: NOT_FOUND });
    return;
  }
  res.json({ ok: true });
});
