/** Collaborators: inviting, accepting and removing (mounted on projectsRouter, see projects.ts) */
import { Router } from 'express';
import { ObjectId } from 'mongodb';
import { collections } from '../db.js';
import { currentUserId } from '../auth-middleware.js';
import { type ProjectDoc } from '../models.js';
import { areFriends, friendsOf, sendFriendRequest } from './friends.js';
import { notifyUser } from '../push.js';
import type {
  ProjectCandidate,
} from '../../../client/src/lib/types.js';
import {
  OWNER_ONLY,
  MAX_MEMBERS,
  memberSchema,
  badRequest,
  notFound,
  accessibleById,
  currentActor,
  entry,
  logged,
  teamIds,
  peopleOf,
  fullView,
  hackathonTeammates,
} from './project-shared.js';

export const membersRouter = Router();

// --- Collaborators --------------------------------------------------------------

/** Friends of the owner, plus teammates from the linked hackathon, who are not on the project yet */
async function candidatesFor(doc: ProjectDoc): Promise<ProjectCandidate[]> {
  const onProject = new Set([...teamIds(doc), ...(doc.pendingInvites ?? []).map((i) => i.userId.toHexString())]);
  const friends = await friendsOf(doc.ownerId);
  const teammates = doc.hackathonId ? await hackathonTeammates(doc.hackathonId, doc.ownerId) : [];
  const list = new Map<string, ProjectCandidate>();
  for (const t of teammates) {
    list.set(t._id.toHexString(), {
      userId: t._id.toHexString(),
      name: t.name,
      username: t.handle ?? '',
      profilePublic: Boolean(t.profilePublic),
      source: 'teammate',
    });
  }
  for (const { since: _since, ...f } of friends) if (!list.has(f.userId)) list.set(f.userId, { ...f, source: 'friend' });
  return [...list.values()].filter((p) => !onProject.has(p.userId)).sort((a, b) => a.name.localeCompare(b.name));
}

membersRouter.get('/:id/candidates', async (req, res) => {
  const filter = accessibleById(req.params.id, res);
  const { projects } = await collections();
  const doc = filter && (await projects.findOne(filter));
  if (!doc) return notFound(res);
  if (!doc.ownerId.equals(currentUserId(res))) {
    res.json({ people: [] });
    return;
  }
  res.json({ people: await candidatesFor(doc) });
});

/**
 * Invite someone to the project. Friends and teammates from the linked hackathon get the invitation now;
 * anyone else (by username) gets a friend request first, and the invitation waits until they accept it
 */
membersRouter.post('/:id/members', async (req, res) => {
  const filter = accessibleById(req.params.id, res);
  if (!filter) return notFound(res);
  const parsed = memberSchema.safeParse(req.body);
  if (!parsed.success) return badRequest(res, parsed.error);

  const actor = await currentActor(res);
  const { projects, users } = await collections();
  const current = await projects.findOne(filter);
  if (!current) return notFound(res);
  if (!current.ownerId.equals(actor._id)) {
    res.status(403).json({ error: OWNER_ONLY });
    return;
  }
  if (actor.isDemo) {
    res.status(403).json({ error: 'Demo accounts cannot invite people. Create an account to work on projects together.' });
    return;
  }
  const target =
    'userId' in parsed.data
      ? await users.findOne({ _id: new ObjectId(parsed.data.userId), isDemo: { $ne: true } }, { projection: { name: 1, handle: 1 } })
      : await users.findOne({ handle: parsed.data.username, isDemo: { $ne: true } }, { projection: { name: 1, handle: 1 } });
  if (!target) {
    res.status(404).json({ error: 'username' in parsed.data ? `No one has the username @${parsed.data.username}.` : 'That person was not found.' });
    return;
  }
  if (target._id.equals(actor._id)) {
    res.status(400).json({ error: "That's you. You own this project." });
    return;
  }
  if (teamIds(current).has(target._id.toHexString())) {
    res.status(409).json({ error: `${target.name} is already on this project.` });
    return;
  }
  if ((current.pendingInvites ?? []).some((i) => i.userId.equals(target._id))) {
    res.status(409).json({ error: `${target.name} is already invited.` });
    return;
  }
  if (current.memberIds.length + (current.pendingInvites ?? []).length >= MAX_MEMBERS) {
    res.status(400).json({ error: `A project can have up to ${MAX_MEMBERS} collaborators, counting invitations.` });
    return;
  }
  const teammate =
    current.hackathonId && (await hackathonTeammates(current.hackathonId, actor._id)).some((t) => t._id.equals(target._id));
  let known = Boolean(teammate) || (await areFriends(actor._id, target._id));
  if (!known && 'userId' in parsed.data) {
    res.status(403).json({ error: 'You can add people on your friend list, or teammates from the linked hackathon.' });
    return;
  }
  // A stranger gets a friend request first; if they had already asked you, you are friends straight away
  if (!known) known = (await sendFriendRequest(actor._id, target._id)) === 'accepted';

  const doc = await projects.findOneAndUpdate(
    { $and: [filter, { 'pendingInvites.userId': { $ne: target._id }, memberIds: { $ne: target._id } }] },
    {
      $push: {
        pendingInvites: { userId: target._id, invitedBy: actor._id, invitedAt: new Date(), waitingForFriendship: !known },
        ...logged(entry(actor, `invited ${target.name}${known ? '' : ' (after they accept a friend request)'}`)),
      },
      $set: { updatedAt: new Date() },
    },
    { returnDocument: 'after' }
  );
  if (!doc) {
    res.status(409).json({ error: `${target.name} is already on this project or invited.` });
    return;
  }
  // Someone who still has to accept a friend request first is told by that request's notification
  if (known) {
    await notifyUser(target._id, {
      topic: 'invites',
      title: `${actor.name} invited you to the project ${doc.title}`,
      body: 'Accept or decline on your Friends page.',
      url: '/friends',
      tag: `project-${doc._id.toHexString()}`,
    });
  }
  res.status(201).json({ project: await fullView(doc, actor._id), awaitingFriend: !known });
});

// Withdraw an invitation (owner only)
membersRouter.delete('/:id/invites/:userId', async (req, res) => {
  const filter = accessibleById(req.params.id, res);
  if (!filter || !ObjectId.isValid(req.params.userId)) return notFound(res);
  const actor = await currentActor(res);
  const { projects } = await collections();
  const current = await projects.findOne(filter);
  if (!current) return notFound(res);
  if (!current.ownerId.equals(actor._id)) {
    res.status(403).json({ error: OWNER_ONLY });
    return;
  }
  const targetId = new ObjectId(req.params.userId);
  if (!(current.pendingInvites ?? []).some((i) => i.userId.equals(targetId))) {
    res.status(404).json({ error: 'That invitation no longer exists.' });
    return;
  }
  const people = await peopleOf([current]);
  const doc = await projects.findOneAndUpdate(
    { _id: current._id },
    {
      $pull: { pendingInvites: { userId: targetId } },
      $push: logged(entry(actor, `withdrew the invitation to ${people.get(targetId.toHexString())?.name ?? 'someone'}`)),
      $set: { updatedAt: new Date() },
    },
    { returnDocument: 'after' }
  );
  res.json({ project: await fullView(doc!, actor._id) });
});

// The owner can remove anyone; a collaborator can remove only themselves (leave). Their cards become unassigned
membersRouter.delete('/:id/members/:userId', async (req, res) => {
  const filter = accessibleById(req.params.id, res);
  if (!filter || !ObjectId.isValid(req.params.userId)) return notFound(res);
  const actor = await currentActor(res);
  const { projects, users } = await collections();
  const current = await projects.findOne(filter);
  if (!current) return notFound(res);

  const targetId = new ObjectId(req.params.userId);
  const isSelf = targetId.equals(actor._id);
  if (current.ownerId.equals(targetId)) {
    res.status(400).json({ error: 'The owner cannot be removed from the project.' });
    return;
  }
  if (!current.ownerId.equals(actor._id) && !isSelf) {
    res.status(403).json({ error: OWNER_ONLY });
    return;
  }
  if (!current.memberIds.some((id) => id.equals(targetId))) {
    res.status(404).json({ error: 'That person is no longer on the project.' });
    return;
  }
  const target = await users.findOne({ _id: targetId }, { projection: { name: 1 } });
  const doc = await projects.findOneAndUpdate(
    { _id: current._id },
    {
      $pull: { memberIds: targetId, members: { userId: targetId } },
      $set: { 'tasks.$[t].assigneeId': null, 'tasks.$[t].assignedBy': null, 'tasks.$[t].assignedAt': null, updatedAt: new Date() },
      $push: logged(entry(actor, isSelf ? 'left the project' : `removed ${target?.name ?? 'a collaborator'} from the project`)),
    },
    { arrayFilters: [{ 't.assigneeId': targetId.toHexString() }], returnDocument: 'after' }
  );
  if (isSelf) await users.updateOne({ _id: actor._id }, { $pull: { profileProjectIds: current._id } });
  res.json({ project: isSelf || !doc ? null : await fullView(doc, actor._id), left: isSelf });
});
