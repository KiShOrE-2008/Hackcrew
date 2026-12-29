/*
 * Projects: the list, creating, reading, editing and deleting them, and project invitations. The board, GitHub,
 * milestones and collaborators have their own files (project-*.ts), mounted on this router at the end.
 */
import { Router } from 'express';
import { ObjectId } from 'mongodb';
import { collections } from '../db.js';
import { currentUserId, requireUser } from '../auth-middleware.js';
import { accessFilter, type ProjectDoc } from '../models.js';
import { deleteDataOf } from '../cleanup.js';
import { plain, postUpdate } from '../discord.js';
import { notify } from '../push.js';
import type {
  MyProjectTask,
  ProjectActivity,
  ProjectInvite,
} from '../../../client/src/lib/types.js';
import {
  OWNER_ONLY,
  MAX_MEMBERS,
  STATUS_LABEL,
  techStack,
  connectRepo,
  createSchema,
  updateSchema,
  badRequest,
  notFound,
  accessibleById,
  currentActor,
  entry,
  logged,
  quote,
  withCardNumbers,
  peopleOf,
  hackathonLinksOf,
  toSummary,
  fullView,
  accessibleHackathon,
  hackathonTeammates,
} from './project-shared.js';
import { boardRouter } from './project-board.js';
import { githubSyncRouter } from './project-github.js';
import { milestonesRouter } from './project-milestones.js';
import { membersRouter } from './project-members.js';

// Re-exported for the modules that import them from here
export { projectProgress } from './project-shared.js';
export { syncRepository } from './project-github.js';

export const projectsRouter = Router();
projectsRouter.use(requireUser('Sign in to manage your projects.'));

// --- Projects ---------------------------------------------------------------

// Every project the user owns or collaborates on, most recently changed first. ?hackathonId= narrows to one hackathon
projectsRouter.get('/', async (req, res) => {
  const userId = currentUserId(res);
  const hackathonId = typeof req.query.hackathonId === 'string' ? req.query.hackathonId : null;
  if (hackathonId !== null && !ObjectId.isValid(hackathonId)) {
    res.json({ projects: [] });
    return;
  }
  const { projects } = await collections();
  const docs = await projects
    .find({ ...accessFilter(userId), ...(hackathonId ? { hackathonId: new ObjectId(hackathonId) } : {}) })
    .sort({ updatedAt: -1 })
    .toArray();
  const [people, links] = await Promise.all([peopleOf(docs), hackathonLinksOf(docs, userId)]);
  const now = Date.now();
  res.json({ projects: docs.map((d) => toSummary(d, userId, people, links, now)) });
});

// Cards assigned to the signed-in user across every project
projectsRouter.get('/my-tasks', async (_req, res) => {
  const userId = currentUserId(res);
  const me = userId.toHexString();
  const { projects } = await collections();
  const docs = await projects
    .find({ ...accessFilter(userId), 'tasks.assigneeId': me }, { projection: { title: 1, tasks: 1 } })
    .toArray();
  const tasks: MyProjectTask[] = docs.flatMap((d) =>
    d.tasks
      .filter((t) => t.assigneeId === me)
      .map((t) => ({ ...t, projectId: d._id.toHexString(), projectTitle: d.title }))
  );
  res.json({ tasks });
});

// Project invitations waiting for the signed-in user (held ones appear once the friend request is accepted)
projectsRouter.get('/invites/mine', async (_req, res) => {
  const userId = currentUserId(res);
  const { projects, users } = await collections();
  const docs = await projects
    .find(
      { pendingInvites: { $elemMatch: { userId, waitingForFriendship: false } } },
      { projection: { title: 1, tagline: 1, pendingInvites: 1 } }
    )
    .toArray();
  const mine = docs.map((d) => ({ doc: d, invite: d.pendingInvites!.find((i) => i.userId.equals(userId))! }));
  const inviters = await users.find({ _id: { $in: mine.map((m) => m.invite.invitedBy) } }, { projection: { name: 1 } }).toArray();
  const invites: ProjectInvite[] = mine
    .map(({ doc, invite }) => ({
      projectId: doc._id.toHexString(),
      projectTitle: doc.title,
      tagline: doc.tagline,
      invitedBy: inviters.find((u) => u._id.equals(invite.invitedBy))?.name ?? 'Someone',
      invitedAt: invite.invitedAt.toISOString(),
    }))
    .sort((a, b) => b.invitedAt.localeCompare(a.invitedAt));
  res.json({ invites });
});

// Accept a project invitation: you join as a collaborator
projectsRouter.post('/:id/invite/accept', async (req, res) => {
  if (!ObjectId.isValid(req.params.id)) return notFound(res);
  const actor = await currentActor(res);
  if (actor.isDemo) {
    res.status(403).json({ error: 'Demo accounts cannot join projects. Create an account to accept the invitation.' });
    return;
  }
  const { projects } = await collections();
  const current = await projects.findOne({
    _id: new ObjectId(req.params.id),
    pendingInvites: { $elemMatch: { userId: actor._id, waitingForFriendship: false } },
  });
  const invite = current?.pendingInvites?.find((i) => i.userId.equals(actor._id));
  if (!current || !invite) {
    res.status(404).json({ error: 'This invitation is no longer available. It may have been withdrawn.' });
    return;
  }
  const doc = await projects.findOneAndUpdate(
    { _id: current._id, 'pendingInvites.userId': actor._id },
    {
      $pull: { pendingInvites: { userId: actor._id } },
      $addToSet: { memberIds: actor._id },
      $push: {
        members: { userId: actor._id, addedBy: invite.invitedBy, addedAt: new Date() },
        ...logged(entry(actor, 'joined the project')),
      },
      $set: { updatedAt: new Date() },
    },
    { returnDocument: 'after' }
  );
  if (!doc) {
    res.status(404).json({ error: 'This invitation is no longer available. It may have been withdrawn.' });
    return;
  }
  await notify(doc.memberIds.filter((id) => !id.equals(actor._id)).concat(doc.ownerId.equals(actor._id) ? [] : [doc.ownerId]), {
    topic: 'invites',
    title: `${actor.name} joined ${doc.title}`,
    body: 'They can see the board and pick up cards now.',
    url: `/projects/${doc._id.toHexString()}`,
  });
  await postUpdate(doc, `👋 **${plain(actor.name)}** joined ${plain(doc.title)}.`, 'project');
  res.json({ project: await fullView(doc, actor._id) });
});

// Decline a project invitation
projectsRouter.delete('/:id/invite', async (req, res) => {
  if (!ObjectId.isValid(req.params.id)) return notFound(res);
  const actor = await currentActor(res);
  const { projects } = await collections();
  const result = await projects.updateOne(
    { _id: new ObjectId(req.params.id), pendingInvites: { $elemMatch: { userId: actor._id, waitingForFriendship: false } } },
    {
      $pull: { pendingInvites: { userId: actor._id } },
      $push: logged(entry(actor, 'declined the invitation')),
      $set: { updatedAt: new Date() },
    }
  );
  if (!result.modifiedCount) {
    res.status(404).json({ error: 'This invitation is no longer available.' });
    return;
  }
  res.json({ ok: true });
});

projectsRouter.post('/', async (req, res) => {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) return badRequest(res, parsed.error);
  const actor = await currentActor(res);
  const { addTeammates, connectRepo: picked, hackathonId, ...fields } = parsed.data;

  const hackathon = hackathonId ? await accessibleHackathon(hackathonId, actor._id) : null;
  if (hackathonId && !hackathon) {
    res.status(404).json({ error: 'That hackathon was not found, or you are no longer on its team.' });
    return;
  }
  const now = new Date();
  const teammates = hackathon && addTeammates ? (await hackathonTeammates(hackathon._id, actor._id)).slice(0, MAX_MEMBERS) : [];
  const activity = [entry(actor, 'created the project')];
  if (teammates.length > 0) {
    activity.push(entry(actor, `invited ${teammates.map((t) => t.name).join(', ')} from team ${hackathon!.teamName}`));
  }

  const doc: ProjectDoc = {
    _id: new ObjectId(),
    ownerId: actor._id,
    memberIds: [],
    members: [],
    // Teammates are invited, and join when they accept
    pendingInvites: teammates.map((t) => ({ userId: t._id, invitedBy: actor._id, invitedAt: now, waitingForFriendship: false })),
    ...fields,
    hackathonId: hackathon?._id ?? null,
    ...(picked && fields.links.repoUrl ? { repoLinkedBy: actor._id } : {}),
    tasks: [],
    milestones: [],
    activity,
    createdAt: now,
    updatedAt: now,
    // Demo projects are removed with the demo account
    ...(actor.expiresAt ? { expiresAt: actor.expiresAt } : {}),
  };
  const { projects } = await collections();
  await projects.insertOne(doc);
  res.status(201).json({ project: await fullView(doc, actor._id) });
});

projectsRouter.get('/:id', async (req, res) => {
  const filter = accessibleById(req.params.id, res);
  const { projects } = await collections();
  const doc = filter && (await projects.findOne(filter));
  if (!doc) return notFound(res);
  res.json({ project: await fullView(await withCardNumbers(doc), currentUserId(res)) });
});

// Edit details. Everyone on the project can; each field is saved on its own so edits rarely collide
projectsRouter.patch('/:id', async (req, res) => {
  const filter = accessibleById(req.params.id, res);
  if (!filter) return notFound(res);
  const parsed = updateSchema.safeParse(req.body);
  if (!parsed.success) return badRequest(res, parsed.error);

  const actor = await currentActor(res);
  const { projects } = await collections();
  const current = await projects.findOne(filter);
  if (!current) return notFound(res);

  const { hackathonId, connectRepo: picked, ...fields } = parsed.data;
  const set: Partial<ProjectDoc> = { ...fields, updatedAt: new Date() };
  // A new or newly picked repository starts afresh, read with the access of whoever picked it
  const repoChanged = fields.links !== undefined && (picked === true || fields.links.repoUrl !== (current.links?.repoUrl ?? ''));
  const connected = repoChanged && picked && fields.links!.repoUrl !== '';
  if (connected) set.repoLinkedBy = actor._id;
  if (hackathonId !== undefined) {
    if (hackathonId === null) set.hackathonId = null;
    else if (!current.hackathonId?.equals(hackathonId)) {
      const hackathon = await accessibleHackathon(hackathonId, actor._id);
      if (!hackathon) {
        res.status(404).json({ error: 'That hackathon was not found, or you are not on its team.' });
        return;
      }
      set.hackathonId = hackathon._id;
    }
  }

  const history: ProjectActivity[] = [];
  if (fields.status && fields.status !== current.status) {
    history.push(entry(actor, `changed the status to ${STATUS_LABEL[fields.status]}`));
  }
  if (fields.title && fields.title !== current.title) history.push(entry(actor, `renamed the project to ${quote(fields.title)}`));
  if (set.hackathonId !== undefined && String(set.hackathonId) !== String(current.hackathonId)) {
    history.push(entry(actor, set.hackathonId ? 'linked the project to a hackathon' : 'unlinked the hackathon'));
  }
  const otherChanged = (['tagline', 'description', 'techStack', 'links', 'startDate', 'targetDate'] as const).some(
    (k) => fields[k] !== undefined && JSON.stringify(fields[k]) !== JSON.stringify(current[k])
  );
  if (otherChanged) history.push(entry(actor, 'updated the project details'));

  const doc = await projects.findOneAndUpdate(
    filter,
    {
      $set: set,
      ...(repoChanged ? { $unset: { github: '' as const, ...(connected ? {} : { repoLinkedBy: '' as const }) } } : {}),
      ...(history.length ? { $push: logged(...history) } : {}),
    },
    { returnDocument: 'after' }
  );
  if (!doc) return notFound(res);
  res.json({ project: await fullView(doc, actor._id) });
});

projectsRouter.delete('/:id', async (req, res) => {
  const filter = accessibleById(req.params.id, res);
  const { projects, users } = await collections();
  const doc = filter && (await projects.findOne(filter));
  if (!doc) return notFound(res);
  if (!doc.ownerId.equals(currentUserId(res))) {
    res.status(403).json({ error: `${OWNER_ONLY} You can leave the project instead.` });
    return;
  }
  await projects.deleteOne({ _id: doc._id });
  await deleteDataOf([doc._id]);
  await users.updateMany({ profileProjectIds: doc._id }, { $pull: { profileProjectIds: doc._id } });
  res.json({ ok: true });
});

projectsRouter.use(boardRouter);
projectsRouter.use(githubSyncRouter);
projectsRouter.use(milestonesRouter);
projectsRouter.use(membersRouter);
