import { Router, type Response } from 'express';
import { ObjectId } from 'mongodb';
import { z } from 'zod';
import { collections } from '../db.js';
import { currentUserId, requireUser } from '../auth-middleware.js';
import {
  accessFilter,
  computeCompletion,
  hackathonInputSchema,
  hackathonUpdateSchema,
  toHackathonDocs,
  toHackathonView,
  type HackathonDoc,
} from '../models.js';
import { buildSampleHackathons } from '../sample-data.js';
import { buildCalendar } from '../calendar.js';
import { inviteEmail, teamUpdateEmail } from '../emails.js';
import { isDeliverable, sendMail } from '../mailer.js';
import { hashToken, newRawToken } from '../tokens.js';
import { areFriends, sendFriendRequest } from './friends.js';
import { notify, notifyUser } from '../push.js';
import { hit } from '../rate-limit.js';
import { plain, postFinishedTasks, postUpdate } from '../discord.js';
import { atVersion, changeTasks, stampTasks } from '../hackathon-tasks.js';
import type { MyTask, TaskView } from '../../../client/src/lib/types.js';
import { teamActivityOf } from '../activity.js';
import { syncListing } from './events.js';
import { deleteDataOf, deleteItemData } from '../cleanup.js';
import type { UserDoc } from '../models.js';

export const hackathonsRouter = Router();

hackathonsRouter.use(requireUser('Sign in to manage your hackathons.'));

const NOT_FOUND = 'Hackathon not found. It may have been deleted, or you are no longer on its team.';
const OWNER_ONLY = 'Only the person who added this hackathon can do that.';
const INVITE_DAYS = 14;
const TEAM_EMAIL_COOLDOWN_MS = 10 * 60 * 1000;
const STUCK_ALERTS = { name: 'stuck-alert', max: 10, windowMs: 60 * 60 * 1000 };

const importSchema = z.object({ hackathons: z.array(hackathonInputSchema).min(1).max(100) });
const taskPatchSchema = z.object({ completed: z.boolean() });
// Invite by email address, a friend by their account id, or anyone by username
const teammateSchema = z.union([
  z.object({
    name: z.string().trim().max(200).optional(),
    email: z.email('Enter a valid email address').trim().toLowerCase(),
    role: z.string().trim().min(1).max(100),
  }),
  z.object({
    friendId: z.string().regex(/^[a-f0-9]{24}$/, 'Unknown friend'),
    role: z.string().trim().min(1).max(100),
  }),
  z.object({
    username: z
      .string()
      .trim()
      .toLowerCase()
      .max(31)
      .transform((v) => v.replace(/^@/, ''))
      .refine((v) => v.length > 0, 'Enter a username'),
    role: z.string().trim().min(1).max(100),
  }),
]);
const teamEmailSchema = z.object({ note: z.string().trim().max(1000).default('') });

/** Filter matching the hackathon only if the signed-in user owns it or is a member */
function accessibleById(id: string, res: Response) {
  if (!ObjectId.isValid(id)) return null;
  return { _id: new ObjectId(id), ...accessFilter(currentUserId(res)) };
}

function notFound(res: Response) {
  res.status(404).json({ error: NOT_FOUND });
}

/** One hackathon for the response, with the current username of every teammate who has joined */
async function fullView(doc: HackathonDoc, viewerId: ObjectId) {
  const view = toHackathonView(doc, viewerId);
  const accountOf = (o: (typeof view.operatives)[number]) => o.userId || o.invitedUserId || null;
  const ids = view.operatives.map(accountOf).filter((id): id is string => Boolean(id && ObjectId.isValid(id)));
  if (ids.length === 0) return view;
  const { users } = await collections();
  const found = await users
    .find({ _id: { $in: ids.map((id) => new ObjectId(id)) } }, { projection: { handle: 1 } })
    .toArray();
  const byId = new Map(found.map((u) => [u._id.toHexString(), u.handle ?? null]));
  return {
    ...view,
    operatives: view.operatives.map((o) => {
      const account = accountOf(o);
      return { ...o, username: account ? (byId.get(account) ?? null) : null };
    }),
  };
}

const viewFor = (res: Response) => (doc: HackathonDoc) => toHackathonView(doc, currentUserId(res));

/** Tasks may only point at people on the team; anything else becomes unassigned */
function cleanTasks(tasks: TaskView[], operatives: HackathonDoc['operatives']) {
  return tasks.map((t) => {
    const assignee = operatives.find((o) => o.id === t.assigneeId);
    return assignee
      ? { ...t, assigneeName: assignee.name, assigneeAvatar: assignee.avatar }
      : { ...t, assigneeId: null };
  });
}

const isSubmitted = (status: HackathonDoc['status']) => status === 'submitted' || status === 'completed';

// List every hackathon the user owns or was invited to
hackathonsRouter.get('/', async (_req, res) => {
  const { hackathons } = await collections();
  const docs = await hackathons.find(accessFilter(currentUserId(res))).sort({ createdAt: -1 }).toArray();
  res.json({ hackathons: docs.map(viewFor(res)) });
});

// Create a hackathon; the creator is added to the team list as the lead
hackathonsRouter.post('/', async (req, res) => {
  const parsed = hackathonInputSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: `Invalid hackathon: ${parsed.error.issues[0].message}` });
    return;
  }

  const userId = currentUserId(res);
  const { users, hackathons } = await collections();
  const user = await users.findOne({ _id: userId });
  const owner = {
    id: `op-${userId.toHexString()}`,
    name: user?.name ?? 'You',
    email: user?.isDemo ? '' : (user?.email ?? ''),
    role: 'Team lead',
    avatar: '',
    userId: userId.toHexString(),
    invitePending: false,
    joinedAt: new Date().toISOString(),
  };
  const operatives = [owner, ...parsed.data.operatives.filter((o) => o.id !== owner.id)];
  const [doc] = toHackathonDocs(
    [{ ...parsed.data, operatives, tasks: cleanTasks(parsed.data.tasks, operatives) }],
    userId,
    user?.expiresAt
  );
  await hackathons.insertOne(doc);
  res.status(201).json({ hackathon: await fullView(doc, userId) });
});

// Add several at once: hackathons saved in the browser before accounts existed
hackathonsRouter.post('/import', async (req, res) => {
  const parsed = importSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: `Could not import: ${parsed.error.issues[0].message}` });
    return;
  }
  const { users, hackathons } = await collections();
  const user = await users.findOne({ _id: currentUserId(res) }, { projection: { expiresAt: 1 } });
  const docs = toHackathonDocs(
    parsed.data.hackathons.map((h) => ({ ...h, tasks: cleanTasks(h.tasks, h.operatives) })),
    currentUserId(res),
    user?.expiresAt
  );
  await hackathons.insertMany(docs);
  res.status(201).json({ hackathons: docs.map(viewFor(res)) });
});

// Add the sample hackathons to the account (expiring with it if it is a demo account)
hackathonsRouter.post('/samples', async (_req, res) => {
  const { users, hackathons } = await collections();
  const user = await users.findOne({ _id: currentUserId(res) });
  const owner = user && { userId: user._id.toHexString(), name: user.name, email: user.isDemo ? '' : user.email };
  const docs = toHackathonDocs(buildSampleHackathons(owner ?? undefined), currentUserId(res), user?.expiresAt);
  await hackathons.insertMany(docs);
  res.status(201).json({ hackathons: docs.map(viewFor(res)) });
});

// Every key date of every hackathon, as one calendar file
hackathonsRouter.get('/calendar.ics', async (_req, res) => {
  const { hackathons } = await collections();
  const docs = await hackathons.find(accessFilter(currentUserId(res))).toArray();
  res
    .type('text/calendar; charset=utf-8')
    .attachment('hackcrew-deadlines.ics')
    .send(buildCalendar('Hackcrew deadlines', docs));
});

// Open tasks assigned to the signed-in user across all their hackathons
hackathonsRouter.get('/my-tasks', async (_req, res) => {
  const userId = currentUserId(res).toHexString();
  const { hackathons } = await collections();
  const docs = await hackathons.find(accessFilter(currentUserId(res))).toArray();
  const tasks: MyTask[] = docs.flatMap((doc) => {
    const h = toHackathonView(doc);
    const mine = new Set(h.operatives.filter((o) => o.userId === userId).map((o) => o.id));
    return h.tasks
      .filter((t) => t.assigneeId && mine.has(t.assigneeId))
      .map((t) => ({ ...t, hackathonId: h.id, hackathonTitle: h.title, hackathonDeadline: h.submissionDeadline }));
  });
  res.json({ tasks });
});

hackathonsRouter.get('/:id', async (req, res) => {
  const filter = accessibleById(req.params.id, res);
  const { hackathons } = await collections();
  const doc = filter && (await hackathons.findOne(filter));
  if (!doc) return notFound(res);
  res.json({ hackathon: await fullView(doc, currentUserId(res)) });
});

// The most events the team heatmap gets, newest first
const MAX_TEAM_ACTIVITY = 5000;

/**
 * Each teammate's dated work for the team heatmap: tasks they ticked off here, and their updates and commits on the
 * projects linked to this hackathon that the viewer can open. Only times and kinds, by operative
 */
hackathonsRouter.get('/:id/activity', async (req, res) => {
  const filter = accessibleById(req.params.id, res);
  const { hackathons } = await collections();
  const doc = filter && (await hackathons.findOne(filter));
  if (!doc) return notFound(res);
  const events = await teamActivityOf(doc, currentUserId(res));
  res.json({ activity: events.slice(0, MAX_TEAM_ACTIVITY) });
});

// --- Idea board ---------------------------------------------------------------------------------------------

const MAX_IDEAS = 50;
const ideaSchema = z.object({
  title: z.string().trim().min(3, 'Give the idea a short name.').max(120),
  description: z.string().trim().max(2000).default(''),
});

/** Loads the hackathon for an idea-board change, or answers 404 */
async function forIdeas(req: { params: { id?: string | string[] } }, res: Response) {
  const filter = accessibleById(String(req.params.id), res);
  const { hackathons } = await collections();
  const doc = filter && (await hackathons.findOne(filter));
  if (!doc) notFound(res);
  return doc;
}

// Add an idea; anyone on the team can
hackathonsRouter.post('/:id/ideas', async (req, res) => {
  const parsed = ideaSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0].message });
    return;
  }
  const doc = await forIdeas(req, res);
  if (!doc) return;
  const me = currentUserId(res);
  const { users, hackathons } = await collections();
  const user = await users.findOne({ _id: me }, { projection: { name: 1 } });
  const idea = {
    id: `idea-${new ObjectId().toHexString()}`,
    ...parsed.data,
    authorId: me.toHexString(),
    authorName: user?.name ?? 'Someone',
    votes: [me.toHexString()],
    createdAt: new Date().toISOString(),
  };
  const updated = await hackathons.findOneAndUpdate(
    { _id: doc._id, [`ideas.${MAX_IDEAS - 1}`]: { $exists: false } },
    { $push: { ideas: idea }, $set: { updatedAt: new Date() } },
    { returnDocument: 'after' }
  );
  if (!updated) {
    res.status(400).json({ error: `The board holds up to ${MAX_IDEAS} ideas. Remove some first.` });
    return;
  }
  res.status(201).json({ hackathon: await fullView(updated, me) });
});

// Vote for an idea, or take your vote back
hackathonsRouter.post('/:id/ideas/:ideaId/vote', async (req, res) => {
  const doc = await forIdeas(req, res);
  if (!doc) return;
  const me = currentUserId(res).toHexString();
  const idea = doc.ideas?.find((i) => i.id === req.params.ideaId);
  if (!idea) return notFound(res);
  const { hackathons } = await collections();
  const updated = await hackathons.findOneAndUpdate(
    { _id: doc._id, 'ideas.id': idea.id },
    idea.votes.includes(me) ? { $pull: { 'ideas.$.votes': me } } : { $addToSet: { 'ideas.$.votes': me } },
    { returnDocument: 'after' }
  );
  if (!updated) return notFound(res);
  res.json({ hackathon: await fullView(updated, currentUserId(res)) });
});

// Remove an idea: its author or the team lead
hackathonsRouter.delete('/:id/ideas/:ideaId', async (req, res) => {
  const doc = await forIdeas(req, res);
  if (!doc) return;
  const me = currentUserId(res);
  const idea = doc.ideas?.find((i) => i.id === req.params.ideaId);
  if (!idea) return notFound(res);
  if (idea.authorId !== me.toHexString() && !doc.ownerId.equals(me)) {
    res.status(403).json({ error: 'Only the person who added it or the team lead can remove an idea.' });
    return;
  }
  const { hackathons } = await collections();
  const updated = await hackathons.findOneAndUpdate(
    { _id: doc._id },
    { $pull: { ideas: { id: idea.id } }, ...(doc.chosenIdeaId === idea.id ? { $unset: { chosenIdeaId: '' } } : {}) },
    { returnDocument: 'after' }
  );
  res.json({ hackathon: await fullView(updated!, me) });
});

// The team lead picks the idea to build: it becomes the problem statement, for the suggested tasks to work from
hackathonsRouter.post('/:id/ideas/:ideaId/choose', async (req, res) => {
  const doc = await forIdeas(req, res);
  if (!doc) return;
  const me = currentUserId(res);
  if (!doc.ownerId.equals(me)) {
    res.status(403).json({ error: `${OWNER_ONLY}` });
    return;
  }
  const idea = doc.ideas?.find((i) => i.id === req.params.ideaId);
  if (!idea) return notFound(res);
  const { hackathons } = await collections();
  const statement = idea.description ? `${idea.title}\n\n${idea.description}` : idea.title;
  const updated = await hackathons.findOneAndUpdate(
    { _id: doc._id },
    { $set: { chosenIdeaId: idea.id, problemStatement: statement.slice(0, 10000), updatedAt: new Date() }, $inc: { version: 1 } },
    { returnDocument: 'after' }
  );
  res.json({ hackathon: await fullView(updated!, me) });
});

hackathonsRouter.get('/:id/calendar.ics', async (req, res) => {
  const filter = accessibleById(req.params.id, res);
  const { hackathons } = await collections();
  const doc = filter && (await hackathons.findOne(filter));
  if (!doc) return notFound(res);
  res
    .type('text/calendar; charset=utf-8')
    .attachment(`${doc.title.replace(/[^\w-]+/g, '-').slice(0, 60) || 'hackathon'}.ics`)
    .send(buildCalendar(doc.title, [doc]));
});

// Save edits. Fails with 409 and the latest version if a teammate saved changes in the meantime
hackathonsRouter.put('/:id', async (req, res) => {
  const filter = accessibleById(req.params.id, res);
  if (!filter) return notFound(res);

  const parsed = hackathonUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: `Invalid hackathon: ${parsed.error.issues[0].message}` });
    return;
  }

  const { hackathons } = await collections();
  const current = await hackathons.findOne(filter);
  if (!current) return notFound(res);

  const { version, ...fields } = parsed.data;
  const tasks = stampTasks(cleanTasks(fields.tasks, current.operatives), current.tasks, currentUserId(res));
  // The day it was marked submitted, for the activity heatmap
  const nowSubmitted = isSubmitted(fields.status);
  const doc = await hackathons.findOneAndUpdate(
    // $and keeps the access check and the version check separate (both use $or)
    { $and: [filter, atVersion(version)] },
    {
      $set: {
        ...fields,
        tasks,
        completion: computeCompletion(tasks),
        updatedAt: new Date(),
        ...(nowSubmitted && !isSubmitted(current.status) ? { submittedAt: new Date() } : {}),
      },
      ...(!nowSubmitted && current.submittedAt ? { $unset: { submittedAt: '' as const } } : {}),
      $inc: { version: 1 },
    },
    { returnDocument: 'after' }
  );
  if (!doc) {
    res.status(409).json({
      error: 'A teammate changed this hackathon while you were editing. The latest version has been loaded.',
      hackathon: await fullView(current, currentUserId(res)),
    });
    return;
  }
  const left = new Set(tasks.map((t) => t.id));
  await deleteItemData(doc._id, current.tasks.filter((t) => !left.has(t.id)).map((t) => t.id));
  // Only the team lead's edits change what the Discover page shows
  if (doc.ownerId.equals(currentUserId(res))) await syncListing(doc);
  await postFinishedTasks(doc, current.tasks, currentUserId(res));
  res.json({ hackathon: await fullView(doc, currentUserId(res)) });
});

// Tick a task on or off without sending the whole hackathon, so teammates rarely collide
hackathonsRouter.patch('/:id/tasks/:taskId', async (req, res) => {
  const filter = accessibleById(req.params.id, res);
  if (!filter) return notFound(res);
  const parsed = taskPatchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Send { "completed": true | false }.' });
    return;
  }

  const result = await changeTasks(filter, currentUserId(res), (h) =>
    h.tasks.some((t) => t.id === req.params.taskId)
      ? h.tasks.map((t) => (t.id === req.params.taskId ? { ...t, completed: parsed.data.completed } : t))
      : 'That task no longer exists.'
  );
  if (result === 'missing') return notFound(res);
  if (result === 'busy') {
    res.status(409).json({ error: 'Too many teammates are editing right now. Try again.' });
    return;
  }
  if ('stopped' in result) {
    res.status(404).json({ error: result.stopped });
    return;
  }
  res.json({ hackathon: await fullView(result.doc, currentUserId(res)) });
});

// "I'm stuck" on a task, or no longer: the team is told when it starts
hackathonsRouter.post('/:id/tasks/:taskId/stuck', async (req, res) => {
  const filter = accessibleById(req.params.id, res);
  if (!filter) return notFound(res);
  const parsed = z.object({ stuck: z.boolean() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Send { "stuck": true | false }.' });
    return;
  }
  const userId = currentUserId(res);
  const { users, hackathons } = await collections();
  const current = await hackathons.findOne(filter);
  if (!current) return notFound(res);
  const task = current.tasks.find((t) => t.id === req.params.taskId);
  if (!task || task.completed) {
    res.status(404).json({ error: 'That task is done or no longer exists.' });
    return;
  }
  const { stuck } = parsed.data;
  const me = await users.findOne({ _id: userId }, { projection: { name: 1 } });
  const changed = await hackathons.updateOne(
    // Only an actual change counts, so pressing twice tells the team once
    { _id: current._id, tasks: { $elemMatch: { id: task.id, completed: false, 'stuck.at': { $exists: !stuck } } } },
    {
      ...(stuck ? { $set: { 'tasks.$.stuck': { by: me?.name ?? 'Someone', at: new Date().toISOString() }, updatedAt: new Date() } } : { $unset: { 'tasks.$.stuck': '' as const } }),
      $inc: { version: 1 },
    }
  );
  if (changed.modifiedCount && stuck && (await hit(STUCK_ALERTS, userId.toHexString())).allowed) {
    const others = [current.ownerId, ...(current.memberIds ?? [])].filter((id) => !id.equals(userId));
    await notify(others, {
      topic: 'tasks',
      title: `${me?.name ?? 'A teammate'} is stuck`,
      body: `${task.title} (${current.title})`,
      url: `/dashboard/hackathons/${current._id.toHexString()}`,
      tag: `stuck-${current._id.toHexString()}-${task.id}`,
    });
    await postUpdate(current, `🆘 **${plain(me?.name ?? 'A teammate', 30)}** is stuck on **${plain(task.title, 80)}** (${plain(current.title, 60)}). Can someone help?`);
  }
  const doc = await hackathons.findOne(filter);
  if (!doc) return notFound(res);
  res.json({ hackathon: await fullView(doc, userId) });
});

const judgingSchema = z.object({
  items: z
    .array(z.object({ id: z.string().min(1).max(100), criterion: z.string().trim().min(1).max(100), note: z.string().trim().max(500), covered: z.boolean() }))
    .max(20, 'Up to 20 criteria.'),
});

// The judging checklist, saved on its own so it never collides with other edits
hackathonsRouter.put('/:id/judging', async (req, res) => {
  const filter = accessibleById(req.params.id, res);
  if (!filter) return notFound(res);
  const parsed = judgingSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0].message });
    return;
  }
  const { hackathons } = await collections();
  const saved = await hackathons.updateOne(filter, { $set: { judging: parsed.data.items, updatedAt: new Date() } });
  if (!saved.matchedCount) return notFound(res);
  res.json({ judging: parsed.data.items });
});

// Invite everyone from another hackathon the lead is on
hackathonsRouter.post('/:id/team/copy', async (req, res) => {
  const filter = accessibleById(req.params.id, res);
  const parsed = z.object({ fromId: z.string().regex(/^[a-f0-9]{24}$/) }).safeParse(req.body);
  if (!filter || !parsed.success) return notFound(res);
  const userId = currentUserId(res);
  const { users, hackathons } = await collections();
  const doc = await hackathons.findOne(filter);
  const source = await hackathons.findOne({ _id: new ObjectId(parsed.data.fromId), ...accessFilter(userId) });
  if (!doc || !source) return notFound(res);
  if (!doc.ownerId.equals(userId)) {
    res.status(403).json({ error: OWNER_ONLY });
    return;
  }
  const inviter = (await users.findOne({ _id: userId }))!;
  if (inviter.isDemo) {
    res.status(403).json({ error: 'Demo accounts cannot invite people. Create an account to build a team.' });
    return;
  }
  let current = doc;
  let added = 0;
  for (const person of source.operatives) {
    const account = person.userId || person.invitedUserId;
    const email = person.email.toLowerCase();
    if (current.operatives.length >= 50 || account === userId.toHexString() || (!account && (!email || email === inviter.email))) continue;
    if (account) {
      if (current.operatives.some((o) => o.userId === account || o.invitedUserId === account)) continue;
      const target = await users.findOne({ _id: new ObjectId(account), isDemo: { $ne: true } });
      if (!target || current.ownerId.equals(target._id)) continue;
      let friends = await areFriends(userId, target._id);
      if (!friends) friends = (await sendFriendRequest(userId, target._id)) === 'accepted';
      current = (await inviteAccount(current, inviter, target, person.role, !friends)).hackathon;
    } else {
      if (current.operatives.some((o) => o.email.toLowerCase() === email)) continue;
      current = (await inviteAddress(current, inviter, email, person.name, person.role)).hackathon;
    }
    added++;
  }
  res.json({ hackathon: await fullView(current, userId), added });
});

hackathonsRouter.delete('/:id', async (req, res) => {
  const filter = accessibleById(req.params.id, res);
  const { hackathons, invites, projects } = await collections();
  const doc = filter && (await hackathons.findOne(filter));
  if (!doc) return notFound(res);
  if (!doc.ownerId.equals(currentUserId(res))) {
    res.status(403).json({ error: `${OWNER_ONLY} You can leave the team instead.` });
    return;
  }
  await hackathons.deleteOne({ _id: doc._id });
  await syncListing(doc, true);
  await deleteDataOf([doc._id]);
  await invites.deleteMany({ hackathonId: doc._id });
  // Projects built for it are kept, just no longer linked
  await projects.updateMany({ hackathonId: doc._id }, { $set: { hackathonId: null } });
  res.json({ ok: true });
});

// --- Team ------------------------------------------------------------------

/**
 * Adds an account to the team list as invited, with an invite they can accept in the app. When held, they
 * are not friends yet: the invite stays hidden from them (and no email is sent) until they accept the
 * friend request, see held-invites.ts
 */
async function inviteAccount(doc: HackathonDoc, inviter: UserDoc, target: UserDoc, role: string, held: boolean) {
  const { hackathons, invites } = await collections();
  const operative = {
    id: `op-${new ObjectId().toHexString()}`,
    name: target.name,
    email: '',
    role,
    avatar: '',
    userId: null,
    invitedUserId: target._id.toHexString(),
    invitePending: true,
    awaitingFriend: held,
    joinedAt: null,
  };
  const updated = await hackathons.findOneAndUpdate(
    { _id: doc._id },
    { $push: { operatives: operative }, $set: { updatedAt: new Date() }, $inc: { version: 1 } },
    { returnDocument: 'after' }
  );
  const token = newRawToken();
  await invites.insertOne({
    _id: new ObjectId(),
    hackathonId: doc._id,
    operativeId: operative.id,
    email: target.email,
    inviteeUserId: target._id,
    invitedBy: inviter._id,
    tokenHash: hashToken(token),
    createdAt: new Date(),
    expiresAt: new Date(Date.now() + INVITE_DAYS * 24 * 60 * 60 * 1000),
    ...(held ? { waitingForFriendship: true } : {}),
  });
  const emailed = !held && isDeliverable(target.email) ? await sendMail(inviteEmail(target.email, inviter.name, doc, token)) : false;
  // A held invitation arrives with the friend request instead, which has its own notification
  if (!held) {
    await notifyUser(target._id, {
      topic: 'invites',
      title: `${inviter.name} invited you to ${doc.title}`,
      body: `Join team ${doc.teamName || doc.title} on Hackcrew. Accept or decline on your Friends page.`,
      url: '/friends',
      tag: `team-${doc._id.toHexString()}`,
    });
  }
  return { hackathon: updated!, emailed };
}

/** Adds someone by email address, and emails them an invite when this account may send one */
async function inviteAddress(doc: HackathonDoc, inviter: UserDoc | null, email: string, name: string | undefined, role: string) {
  const { hackathons, invites } = await collections();
  const namePart = email.split('@')[0];
  const operative = {
    id: `op-${new ObjectId().toHexString()}`,
    name: name || namePart.charAt(0).toUpperCase() + namePart.slice(1),
    email,
    role,
    avatar: '',
    userId: null,
    invitePending: true,
    joinedAt: null,
  };

  const updated = await hackathons.findOneAndUpdate(
    { _id: doc._id },
    { $push: { operatives: operative }, $set: { updatedAt: new Date() }, $inc: { version: 1 } },
    { returnDocument: 'after' }
  );

  // Demo accounts can list teammates but never send email
  let emailed = false;
  if (!inviter?.isDemo && isDeliverable(email)) {
    const token = newRawToken();
    await invites.insertOne({
      _id: new ObjectId(),
      hackathonId: doc._id,
      operativeId: operative.id,
      email,
      invitedBy: inviter!._id,
      tokenHash: hashToken(token),
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + INVITE_DAYS * 24 * 60 * 60 * 1000),
    });
    emailed = await sendMail(inviteEmail(email, inviter?.name ?? 'A teammate', doc, token));
  }

  return { hackathon: updated!, emailed };
}

// Add someone to the team list and invite them to join on Hackcrew
hackathonsRouter.post('/:id/team', async (req, res) => {
  const filter = accessibleById(req.params.id, res);
  if (!filter) return notFound(res);
  const parsed = teammateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0].message });
    return;
  }

  const userId = currentUserId(res);
  const { users, hackathons } = await collections();
  const doc = await hackathons.findOne(filter);
  if (!doc) return notFound(res);
  if (!doc.ownerId.equals(userId)) {
    res.status(403).json({ error: OWNER_ONLY });
    return;
  }
  const inviter = await users.findOne({ _id: userId });
  const { role } = parsed.data;

  // An account: a friend gets the invitation now; anyone else gets a friend request first, and the
  // invitation waits until they accept it. Their email is not shown to the team either way
  if ('friendId' in parsed.data || 'username' in parsed.data) {
    if (inviter?.isDemo) {
      res.status(403).json({ error: 'Demo accounts cannot invite people by account. Create an account to build a team.' });
      return;
    }
    const target =
      'friendId' in parsed.data
        ? await users.findOne({ _id: new ObjectId(parsed.data.friendId), isDemo: { $ne: true } })
        : await users.findOne({ handle: parsed.data.username, isDemo: { $ne: true } });
    if (!target) {
      res.status(404).json({ error: 'username' in parsed.data ? `No one has the username @${parsed.data.username}.` : 'That person was not found.' });
      return;
    }
    if (target._id.equals(userId)) {
      res.status(400).json({ error: "That's you. You are already on the team." });
      return;
    }
    let friends = await areFriends(userId, target._id);
    if (!friends && 'friendId' in parsed.data) {
      res.status(403).json({ error: 'You can only invite people on your friend list this way.' });
      return;
    }
    const hex = target._id.toHexString();
    if (doc.ownerId.equals(target._id) || doc.operatives.some((o) => o.userId === hex || o.invitedUserId === hex)) {
      res.status(409).json({ error: `${target.name} is already on the team.` });
      return;
    }
    // If they had already sent you a friend request, this accepts it and you are friends straight away
    if (!friends) friends = (await sendFriendRequest(userId, target._id)) === 'accepted';
    const { hackathon, emailed } = await inviteAccount(doc, inviter!, target, role, !friends);
    res.status(201).json({ hackathon: await fullView(hackathon, userId), emailed, awaitingFriend: !friends });
    return;
  }

  const { email } = parsed.data;
  if (doc.operatives.some((o) => o.email.toLowerCase() === email)) {
    res.status(409).json({ error: `${email} is already on the team.` });
    return;
  }
  const { hackathon: updated, emailed } = await inviteAddress(doc, inviter, email, parsed.data.name, role);

  res.status(201).json({ hackathon: await fullView(updated, userId), emailed });
});

// Change what a teammate does on the team
hackathonsRouter.patch('/:id/team/:operativeId', async (req, res) => {
  const filter = accessibleById(req.params.id, res);
  if (!filter) return notFound(res);
  const parsed = z.object({ role: z.string().trim().min(1).max(100) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Send { "role": "Designer" }.' });
    return;
  }
  const userId = currentUserId(res);
  const { hackathons } = await collections();
  const doc = await hackathons.findOne(filter);
  if (!doc) return notFound(res);
  if (!doc.ownerId.equals(userId)) {
    res.status(403).json({ error: OWNER_ONLY });
    return;
  }
  const updated = await hackathons.findOneAndUpdate(
    { _id: doc._id, 'operatives.id': req.params.operativeId },
    { $set: { 'operatives.$.role': parsed.data.role, updatedAt: new Date() }, $inc: { version: 1 } },
    { returnDocument: 'after' }
  );
  if (!updated) {
    res.status(404).json({ error: 'That person is no longer on the team.' });
    return;
  }
  res.json({ hackathon: await fullView(updated, userId) });
});

// Remove someone from the team. The owner can remove anyone else; a member can remove only themselves (leave)
hackathonsRouter.delete('/:id/team/:operativeId', async (req, res) => {
  const filter = accessibleById(req.params.id, res);
  if (!filter) return notFound(res);
  const userId = currentUserId(res);
  const { hackathons, invites } = await collections();
  const doc = await hackathons.findOne(filter);
  if (!doc) return notFound(res);

  const operative = doc.operatives.find((o) => o.id === req.params.operativeId);
  if (!operative) {
    res.status(404).json({ error: 'That person is no longer on the team.' });
    return;
  }
  const isOwner = doc.ownerId.equals(userId);
  const isSelf = operative.userId === userId.toHexString();
  if (operative.userId === doc.ownerId.toHexString()) {
    res.status(400).json({ error: 'The person who added the hackathon cannot be removed from its team.' });
    return;
  }
  if (!isOwner && !isSelf) {
    res.status(403).json({ error: OWNER_ONLY });
    return;
  }

  const updated = await hackathons.findOneAndUpdate(
    { _id: doc._id },
    {
      $pull: {
        operatives: { id: operative.id },
        ...(operative.userId && ObjectId.isValid(operative.userId) ? { memberIds: new ObjectId(operative.userId) } : {}),
      },
      // Only their tasks are touched, so one a teammate ticks at the same moment is not undone
      $set: { 'tasks.$[t].assigneeId': null, updatedAt: new Date() },
      // Someone who had joined takes their free hours along; if the lead removed them, the join code stops working
      // too, or they could walk back in with it
      ...(operative.userId
        ? { $unset: { [`availability.${operative.userId}`]: '' as const, ...(isSelf ? {} : { joinLink: '' as const }) } }
        : {}),
      $inc: { version: 1 },
    },
    { arrayFilters: [{ 't.assigneeId': operative.id }], returnDocument: 'after' }
  );
  await invites.deleteMany({ hackathonId: doc._id, operativeId: operative.id });
  res.json({ hackathon: isSelf ? null : await fullView(updated!, userId), left: isSelf });
});

// Email a status update to everyone on the team who has an account
hackathonsRouter.post('/:id/email-team', async (req, res) => {
  const filter = accessibleById(req.params.id, res);
  if (!filter) return notFound(res);
  const parsed = teamEmailSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Keep the note under 1000 characters.' });
    return;
  }

  const userId = currentUserId(res);
  const { users, hackathons } = await collections();
  const sender = await users.findOne({ _id: userId });
  if (sender?.isDemo) {
    res.status(403).json({ error: 'Demo accounts cannot send email. Create an account to email your team.' });
    return;
  }

  // Claim the send slot atomically so double clicks or two teammates cannot spam the team
  const cutoff = new Date(Date.now() - TEAM_EMAIL_COOLDOWN_MS);
  const doc = await hackathons.findOneAndUpdate(
    { $and: [filter, { $or: [{ lastTeamEmailAt: { $exists: false } }, { lastTeamEmailAt: { $lt: cutoff } }] }] },
    { $set: { lastTeamEmailAt: new Date() } },
    { returnDocument: 'after' }
  );
  if (!doc) {
    const exists = await hackathons.findOne(filter, { projection: { _id: 1 } });
    if (!exists) return notFound(res);
    res.status(429).json({ error: 'The team was emailed less than 10 minutes ago. Try again a little later.' });
    return;
  }

  const recipients = await users
    .find({ _id: { $in: [doc.ownerId, ...doc.memberIds] }, isDemo: { $ne: true } }, { projection: { email: 1 } })
    .toArray();
  const to = recipients.map((u) => u.email).filter(isDeliverable);
  const sent = await sendMail(teamUpdateEmail(to, sender?.name ?? 'A teammate', doc, parsed.data.note));
  if (!sent) {
    await hackathons.updateOne({ _id: doc._id }, { $unset: { lastTeamEmailAt: '' } });
    res.status(502).json({ error: 'The email could not be sent. Check the email settings on the server.' });
    return;
  }
  res.json({ sent: to.length });
});
