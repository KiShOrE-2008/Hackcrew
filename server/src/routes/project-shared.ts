/** What the project routes share: limits, request schemas, access checks and how a project is shown */
import { type Response } from 'express';
import { ObjectId, type Filter } from 'mongodb';
import { z } from 'zod';
import { collections } from '../db.js';
import { currentUserId } from '../auth-middleware.js';
import {
  accessFilter,
  isoDate,
  link,
  type ProjectDoc,
  type UserDoc,
} from '../models.js';
import { parseGitHubRepo } from '../github.js';
import type {
  BoardColumn,
  ProjectActivity,
  ProjectGitHub,
  ProjectHackathonLink,
  ProjectStatus,
  ProjectSummary,
  ProjectTask,
  ProjectView,
} from '../../../client/src/lib/types.js';

export const NOT_FOUND = 'Project not found. It may have been deleted, or you are no longer a collaborator.';
export const OWNER_ONLY = 'Only the owner of this project can do that.';
export const TASK_GONE = 'That task no longer exists. Someone may have deleted it.';
export const MILESTONE_GONE = 'That milestone no longer exists.';
export const MAX_TASKS = 500;
export const MAX_MILESTONES = 50;
export const MAX_MEMBERS = 20;
export const MAX_ACTIVITY = 100;
// A project's repository is read from GitHub at most this often, however many people open it
export const GITHUB_SYNC_COOLDOWN_MS = 30 * 1000;

export const COLUMN_LABEL: Record<BoardColumn, string> = {
  backlog: 'Backlog',
  todo: 'To do',
  in_progress: 'In progress',
  review: 'In review',
  done: 'Done',
};

export const STATUS_LABEL: Record<ProjectStatus, string> = {
  idea: 'Idea',
  building: 'Building',
  paused: 'Paused',
  shipped: 'Shipped',
  archived: 'Archived',
};

export const EMPTY_LINKS = { repoUrl: '', demoUrl: '', videoUrl: '', deckUrl: '' };

export const objectIdString = z.string().regex(/^[a-f0-9]{24}$/, 'Unknown id');
export const optionalDate = isoDate.nullable();
export const statusEnum = z.enum(['idea', 'building', 'paused', 'shipped', 'archived']);
export const columnEnum = z.enum(['backlog', 'todo', 'in_progress', 'review', 'done']);
export const priorityEnum = z.enum(['high', 'medium', 'low']);
export const nonEmpty = (o: object) => Object.keys(o).length > 0;

// Tags such as "React", kept once each regardless of case (the first spelling wins)
export const techStack = z
  .array(z.string().trim().min(1).max(30))
  .max(20, 'Keep the tech stack to 20 items')
  .transform((list) => list.filter((t, i) => list.findIndex((o) => o.toLowerCase() === t.toLowerCase()) === i));

export const linksSchema = z.object({
  repoUrl: link.default(''),
  demoUrl: link.default(''),
  videoUrl: link.default(''),
  deckUrl: link.default(''),
});

export const detailFields = {
  title: z.string().trim().min(1, 'Give the project a name').max(120),
  tagline: z.string().trim().max(160, 'Keep the tagline under 160 characters'),
  description: z.string().max(5000),
  status: statusEnum,
  hackathonId: objectIdString.nullable(),
  techStack,
  links: linksSchema,
  startDate: optionalDate,
  targetDate: optionalDate,
};

// The code link was picked from the sender's connected GitHub, so read it with their access. Never assumed from the
// link alone: a teammate could have put someone else's private repository there to have it read for them
export const connectRepo = z.boolean().optional();

export const createSchema = z.object({
  title: detailFields.title,
  tagline: detailFields.tagline.default(''),
  description: detailFields.description.default(''),
  status: statusEnum.default('building'),
  hackathonId: detailFields.hackathonId.default(null),
  techStack: techStack.default([]),
  links: linksSchema.default(EMPTY_LINKS),
  startDate: optionalDate.default(null),
  targetDate: optionalDate.default(null),
  // Adds the linked hackathon's teammates who have joined with an account as collaborators
  addTeammates: z.boolean().default(false),
  connectRepo,
});
export const updateSchema = z.object({ ...detailFields, connectRepo }).partial().refine(nonEmpty, 'Nothing to change');

export const taskFields = {
  title: z.string().trim().min(1, 'Give the task a title').max(300),
  notes: z.string().max(5000),
  column: columnEnum,
  priority: priorityEnum,
  assigneeId: objectIdString.nullable(),
  dueDate: optionalDate,
  milestoneId: z.string().max(100).nullable(),
  pullRequest: z.number().int().min(1).max(10_000_000).nullable(),
};
export const taskCreateSchema = z.object({
  title: taskFields.title,
  notes: taskFields.notes.default(''),
  column: columnEnum.default('todo'),
  priority: priorityEnum.default('medium'),
  assigneeId: taskFields.assigneeId.default(null),
  dueDate: optionalDate.default(null),
  milestoneId: taskFields.milestoneId.default(null),
  pullRequest: taskFields.pullRequest.default(null),
});
export const taskUpdateSchema = z.object(taskFields).partial().refine(nonEmpty, 'Nothing to change');

export const milestoneTitle = z.string().trim().min(1, 'Give the milestone a name').max(120);
export const milestoneCreateSchema = z.object({ title: milestoneTitle, dueDate: optionalDate.default(null) });
export const milestoneUpdateSchema = z
  .object({ title: milestoneTitle, dueDate: optionalDate, done: z.boolean() })
  .partial()
  .refine(nonEmpty, 'Nothing to change');

// A friend or linked-hackathon teammate by account id, or anyone by username
export const memberSchema = z.union([
  z.object({ userId: objectIdString }),
  z.object({
    username: z
      .string()
      .trim()
      .toLowerCase()
      .max(31)
      .transform((v) => v.replace(/^@/, ''))
      .refine((v) => v.length > 0, 'Enter a username'),
  }),
]);

export type Actor = Pick<UserDoc, '_id' | 'name' | 'isDemo' | 'expiresAt'>;

export function badRequest(res: Response, error: z.ZodError) {
  res.status(400).json({ error: error.issues[0].message });
}

export function notFound(res: Response) {
  res.status(404).json({ error: NOT_FOUND });
}

/** Filter matching the project only if the signed-in user owns it or collaborates on it */
export function accessibleById(id: string, res: Response): Filter<ProjectDoc> | null {
  if (!ObjectId.isValid(id)) return null;
  return { _id: new ObjectId(id), ...accessFilter(currentUserId(res)) };
}

export async function currentActor(res: Response): Promise<Actor> {
  const { users } = await collections();
  const user = await users.findOne({ _id: currentUserId(res) }, { projection: { name: 1, isDemo: 1, expiresAt: 1 } });
  return user ?? { _id: currentUserId(res), name: 'Someone' };
}

export const entry = (actor: Actor, text: string): ProjectActivity => ({
  id: new ObjectId().toHexString(),
  at: new Date().toISOString(),
  actorId: actor._id.toHexString(),
  actorName: actor.name,
  text,
});

/** A history line written by Hackcrew on GitHub's behalf, e.g. when a linked pull request is merged */
export const githubEntry = (text: string): ProjectActivity => ({
  id: new ObjectId().toHexString(),
  at: new Date().toISOString(),
  actorId: 'github',
  actorName: 'GitHub',
  text,
});

/** The repository the project links to, with the last snapshot read from it if it is for that repository */
export function githubOf(doc: ProjectDoc): ProjectGitHub | null {
  const repo = parseGitHubRepo(doc.links?.repoUrl);
  if (!repo) return null;
  const snapshot = doc.github?.repo.toLowerCase() === repo.toLowerCase() ? doc.github : null;
  return {
    repo,
    url: `https://github.com/${repo}`,
    private: snapshot?.private ?? false,
    live: snapshot?.live ?? false,
    syncedAt: snapshot?.syncedAt?.toISOString() ?? null,
    error: snapshot?.error ?? null,
    info: snapshot?.info ?? null,
    commits: snapshot?.commits ?? [],
    pulls: snapshot?.pulls ?? [],
  };
}

/** $push for new history lines, keeping only the latest ones */
export const logged = (...entries: ProjectActivity[]) => ({ activity: { $each: entries, $slice: -MAX_ACTIVITY } });

export const quote = (s: string) => `“${s.length > 60 ? `${s.slice(0, 57)}…` : s}”`;

/** Share of cards that are done, as a whole percentage */
export function projectProgress(tasks: Pick<ProjectTask, 'column'>[]) {
  return tasks.length ? Math.round((tasks.filter((t) => t.column === 'done').length / tasks.length) * 100) : 0;
}

export const isTaskOverdue = (t: ProjectTask, now: number) => t.column !== 'done' && Boolean(t.dueDate) && Date.parse(t.dueDate!) < now;

/** Account ids that can be assigned cards: the owner and every collaborator */
export const teamIds = (doc: ProjectDoc) => new Set([doc.ownerId, ...doc.memberIds].map((id) => id.toHexString()));

/**
 * Gives every card a short number (C-1, C-2, …) for commit messages to name. Cards made before numbers existed
 * get theirs here, in board order; if a teammate changes the cards at the same moment, this waits for next time
 */
export async function withCardNumbers(doc: ProjectDoc): Promise<ProjectDoc> {
  const missing = doc.tasks.some((t) => !t.number);
  if (!missing && doc.cardCounter !== undefined) return doc;
  let n = Math.max(0, doc.cardCounter ?? 0, ...doc.tasks.map((t) => t.number ?? 0));
  const set: Record<string, number> = {};
  const filter: Record<string, unknown> = { _id: doc._id };
  doc.tasks.forEach((t, i) => {
    if (t.number) return;
    set[`tasks.${i}.number`] = ++n;
    filter[`tasks.${i}.id`] = t.id;
  });
  set.cardCounter = n;
  const { projects } = await collections();
  return (await projects.findOneAndUpdate(filter, { $set: set }, { returnDocument: 'after' })) ?? doc;
}

/** The next card number, handed out once even when two cards are added at the same moment */
export async function nextCardNumber(doc: ProjectDoc) {
  const numbered = await withCardNumbers(doc);
  const { projects } = await collections();
  const after = await projects.findOneAndUpdate({ _id: numbered._id }, { $inc: { cardCounter: 1 } }, { returnDocument: 'after', projection: { cardCounter: 1 } });
  return after?.cardCounter ?? numbered.tasks.length + 1;
}

/** Names and usernames of everyone on (or invited to) the given projects */
export async function peopleOf(docs: ProjectDoc[]) {
  const ids = [
    ...new Set(
      docs.flatMap((d) => [d.ownerId, ...d.memberIds, ...(d.pendingInvites ?? []).map((i) => i.userId)].map((id) => id.toHexString()))
    ),
  ];
  const { users } = await collections();
  const found = await users
    .find({ _id: { $in: ids.map((id) => new ObjectId(id)) } }, { projection: { name: 1, handle: 1 } })
    .toArray();
  return new Map(found.map((u) => [u._id.toHexString(), { name: u.name, username: u.handle ?? '' }]));
}

/** The hackathons the projects are linked to, and whether the viewer can open each */
export async function hackathonLinksOf(docs: ProjectDoc[], viewerId: ObjectId) {
  const ids = docs.flatMap((d) => (d.hackathonId ? [d.hackathonId] : []));
  if (ids.length === 0) return new Map<string, ProjectHackathonLink>();
  const { hackathons } = await collections();
  const found = await hackathons
    .find({ _id: { $in: ids } }, { projection: { title: 1, teamName: 1, ownerId: 1, memberIds: 1 } })
    .toArray();
  return new Map(
    found.map((h) => [
      h._id.toHexString(),
      {
        id: h._id.toHexString(),
        title: h.title,
        teamName: h.teamName,
        canOpen: h.ownerId.equals(viewerId) || h.memberIds.some((id) => id.equals(viewerId)),
      },
    ])
  );
}

export type People = Awaited<ReturnType<typeof peopleOf>>;
export type HackathonLinks = Awaited<ReturnType<typeof hackathonLinksOf>>;

export function membersOf(doc: ProjectDoc, people: People): ProjectView['members'] {
  const owner = people.get(doc.ownerId.toHexString());
  return [
    ...(owner
      ? [{ userId: doc.ownerId.toHexString(), ...owner, position: 'owner' as const, addedAt: doc.createdAt.toISOString() }]
      : []),
    ...doc.members.flatMap((m) => {
      const person = people.get(m.userId.toHexString());
      return person
        ? [{ userId: m.userId.toHexString(), ...person, position: 'collaborator' as const, addedAt: m.addedAt.toISOString() }]
        : [];
    }),
  ];
}

export function toProjectView(doc: ProjectDoc, viewerId: ObjectId, people: People, links: HackathonLinks): ProjectView {
  return {
    id: doc._id.toHexString(),
    title: doc.title,
    tagline: doc.tagline,
    description: doc.description,
    status: doc.status,
    techStack: doc.techStack,
    links: { ...EMPTY_LINKS, ...doc.links },
    startDate: doc.startDate,
    targetDate: doc.targetDate,
    hackathon: doc.hackathonId ? (links.get(doc.hackathonId.toHexString()) ?? null) : null,
    members: membersOf(doc, people),
    invited: (doc.pendingInvites ?? []).flatMap((i) => {
      const person = people.get(i.userId.toHexString());
      return person
        ? [{ userId: i.userId.toHexString(), ...person, invitedAt: i.invitedAt.toISOString(), waitingForFriendship: i.waitingForFriendship }]
        : [];
    }),
    tasks: doc.tasks.map((t) => ({ ...t, pullRequest: t.pullRequest ?? null })),
    milestones: doc.milestones,
    activity: [...doc.activity].reverse(),
    github: githubOf(doc),
    progress: projectProgress(doc.tasks),
    role: doc.ownerId.equals(viewerId) ? 'owner' : 'collaborator',
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export function toSummary(doc: ProjectDoc, viewerId: ObjectId, people: People, links: HackathonLinks, now: number): ProjectSummary {
  const me = viewerId.toHexString();
  const next = doc.milestones
    .filter((m) => !m.done)
    .sort((a, b) => (a.dueDate ? Date.parse(a.dueDate) : Infinity) - (b.dueDate ? Date.parse(b.dueDate) : Infinity))[0];
  return {
    id: doc._id.toHexString(),
    title: doc.title,
    tagline: doc.tagline,
    status: doc.status,
    techStack: doc.techStack,
    targetDate: doc.targetDate,
    hackathon: doc.hackathonId ? (links.get(doc.hackathonId.toHexString()) ?? null) : null,
    members: membersOf(doc, people).map(({ userId, name, username }) => ({ userId, name, username })),
    counts: {
      total: doc.tasks.length,
      done: doc.tasks.filter((t) => t.column === 'done').length,
      inProgress: doc.tasks.filter((t) => t.column === 'in_progress' || t.column === 'review').length,
      overdue: doc.tasks.filter((t) => isTaskOverdue(t, now)).length,
      mine: doc.tasks.filter((t) => t.column !== 'done' && t.assigneeId === me).length,
    },
    nextMilestone: next ? { id: next.id, title: next.title, dueDate: next.dueDate } : null,
    progress: projectProgress(doc.tasks),
    role: doc.ownerId.equals(viewerId) ? 'owner' : 'collaborator',
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export async function fullView(doc: ProjectDoc, viewerId: ObjectId) {
  const [people, links] = await Promise.all([peopleOf([doc]), hackathonLinksOf([doc], viewerId)]);
  return toProjectView(doc, viewerId, people, links);
}

/** A hackathon the user is on, or null */
export async function accessibleHackathon(id: string, userId: ObjectId) {
  const { hackathons } = await collections();
  return hackathons.findOne({ _id: new ObjectId(id), ...accessFilter(userId) });
}

/** People on the linked hackathon's team who have joined with a (non-demo) account */
export async function hackathonTeammates(hackathonId: ObjectId, viewerId: ObjectId) {
  const hackathon = await accessibleHackathon(hackathonId.toHexString(), viewerId);
  if (!hackathon) return [];
  const ids = hackathon.operatives
    .map((o) => o.userId)
    .filter((id): id is string => Boolean(id && ObjectId.isValid(id) && id !== viewerId.toHexString()));
  const { users } = await collections();
  return users
    .find(
      { _id: { $in: ids.map((id) => new ObjectId(id)) }, isDemo: { $ne: true } },
      { projection: { name: 1, handle: 1, profilePublic: 1 } }
    )
    .toArray();
}
