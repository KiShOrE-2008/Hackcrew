import { Router, type NextFunction, type Request, type Response } from 'express';
import { ObjectId } from 'mongodb';
import { collections } from '../db.js';
import { currentUserId, requireUser } from '../auth-middleware.js';
import { hashToken } from '../tokens.js';
import { notify } from '../push.js';
import { plain, postUpdate } from '../discord.js';
import { findByJoinCode, MAX_TEAM, newOperativeId, readJoinCode, TooManyCodes } from '../join-code.js';
import { clientIp, tooMany } from '../rate-limit.js';
import type { HackathonDoc, InviteDoc, UserDoc } from '../models.js';
import type { TeamInvite } from '../../../client/src/lib/types.js';

export const invitesRouter = Router();

const INVALID = 'This invite link is invalid or has expired. Ask your teammate to invite you again.';
const WRONG_CODE = 'No team has this code. Check it with your team lead; codes stop working after a week.';
const GONE = 'This invite is no longer available. It may have expired or been withdrawn.';
const DEMO = 'Demo accounts cannot join teams. Create an account to accept the invite.';

/** What an invite link opens: an emailed invite for one person, or a team's join code (then invite is null) */
export async function findInvite(token: string, ip: string) {
  const code = readJoinCode(token);
  if (code) {
    const found = await findByJoinCode(code, ip);
    return found && { ...found, invite: null };
  }
  const { invites, hackathons, users } = await collections();
  const invite = await invites.findOne({
    tokenHash: hashToken(token),
    waitingForFriendship: { $ne: true },
    expiresAt: { $gt: new Date() },
  });
  if (!invite) return null;
  const hackathon = await hackathons.findOne({ _id: invite.hackathonId });
  if (!hackathon || !hackathon.operatives.some((o) => o.id === invite.operativeId)) return null;
  const inviter = await users.findOne({ _id: invite.invitedBy }, { projection: { name: 1 } });
  return { invite, hackathon, inviterName: inviter?.name ?? 'A teammate' };
}

/** Puts the user on the team in the invited person's place and uses up the invite */
async function joinTeam(invite: InviteDoc, hackathon: HackathonDoc, user: UserDoc) {
  const { hackathons, invites } = await collections();
  const alreadyIn = hackathon.ownerId.equals(user._id) || hackathon.memberIds.some((id) => id.equals(user._id));
  if (!alreadyIn) {
    await hackathons.updateOne(
      { _id: hackathon._id },
      {
        $addToSet: { memberIds: user._id },
        $set: {
          'operatives.$[op].userId': user._id.toHexString(),
          'operatives.$[op].invitedUserId': null,
          'operatives.$[op].invitePending': false,
          'operatives.$[op].awaitingFriend': false,
          'operatives.$[op].joinedAt': new Date().toISOString(),
          'operatives.$[op].name': user.name,
          updatedAt: new Date(),
        },
        $inc: { version: 1 },
      },
      { arrayFilters: [{ 'op.id': invite.operativeId }] }
    );
  }
  // Someone already on the team opening the link (the lead checking it, say) leaves it for the person it was sent to
  if (!alreadyIn || invite.inviteeUserId?.equals(user._id)) await invites.deleteOne({ _id: invite._id });
  if (!alreadyIn) await announceJoined(hackathon, user);
  return { hackathonId: hackathon._id.toHexString(), alreadyMember: alreadyIn };
}

/** Everyone already on the team hears that someone joined */
async function announceJoined(hackathon: HackathonDoc, user: UserDoc) {
  await notify([hackathon.ownerId, ...hackathon.memberIds].filter((id) => !id.equals(user._id)), {
    topic: 'invites',
    title: `${user.name} joined ${hackathon.teamName || 'your team'}`,
    body: `They are on the team for ${hackathon.title} now.`,
    url: `/dashboard/hackathons/${hackathon._id.toHexString()}`,
  });
  await postUpdate(hackathon, `👋 **${plain(user.name)}** joined the team for ${plain(hackathon.title)}.`);
}

/** Joins with the team's code: in the place kept for them if they were also invited, or as a new teammate */
async function joinWithCode(hackathon: HackathonDoc, user: UserDoc) {
  const hackathonId = hackathon._id.toHexString();
  if (hackathon.ownerId.equals(user._id) || hackathon.memberIds.some((id) => id.equals(user._id))) {
    return { hackathonId, alreadyMember: true };
  }
  const { hackathons, invites } = await collections();
  const invite = await invites.findOne({
    hackathonId: hackathon._id,
    operativeId: { $in: hackathon.operatives.filter((o) => o.invitePending).map((o) => o.id) },
    $or: [{ inviteeUserId: user._id }, ...(user.emailVerified ? [{ email: user.email }] : [])],
  });
  if (invite) return joinTeam(invite, hackathon, user);
  const joined = await hackathons.updateOne(
    // The code may have been turned off, or the last place taken, a moment ago
    {
      _id: hackathon._id,
      'joinLink.code': hackathon.joinLink!.code,
      memberIds: { $ne: user._id },
      [`operatives.${MAX_TEAM - 1}`]: { $exists: false },
    },
    {
      $addToSet: { memberIds: user._id },
      $push: {
        operatives: {
          id: newOperativeId(),
          name: user.name,
          email: '',
          role: 'Member',
          avatar: '',
          userId: user._id.toHexString(),
          invitePending: false,
          joinedAt: new Date().toISOString(),
        },
      },
      $set: { updatedAt: new Date() },
      $inc: { version: 1 },
    }
  );
  if (!joined.modifiedCount) {
    const now = await hackathons.findOne({ _id: hackathon._id, memberIds: user._id }, { projection: { _id: 1 } });
    return now ? { hackathonId, alreadyMember: true } : null;
  }
  await announceJoined(hackathon, user);
  return { hackathonId, alreadyMember: false };
}

/** An invite addressed to the signed-in user's account (sent to a friend), if it is still valid */
async function findMyInvite(id: string, userId: ObjectId) {
  if (!ObjectId.isValid(id)) return null;
  const { invites, hackathons } = await collections();
  const invite = await invites.findOne({
    _id: new ObjectId(id),
    inviteeUserId: userId,
    waitingForFriendship: { $ne: true },
    expiresAt: { $gt: new Date() },
  });
  if (!invite) return null;
  const hackathon = await hackathons.findOne({ _id: invite.hackathonId });
  if (!hackathon || !hackathon.operatives.some((o) => o.id === invite.operativeId)) return null;
  return { invite, hackathon };
}

// Team invites waiting for the signed-in user (from friends), newest first
invitesRouter.get('/mine', requireUser('Not signed in'), async (_req, res) => {
  const userId = currentUserId(res);
  const { invites, hackathons, users } = await collections();
  const mine = await invites
    .find({ inviteeUserId: userId, waitingForFriendship: { $ne: true }, expiresAt: { $gt: new Date() } })
    .sort({ createdAt: -1 })
    .toArray();
  const docs = await hackathons.find({ _id: { $in: mine.map((i) => i.hackathonId) } }).toArray();
  const inviters = await users.find({ _id: { $in: mine.map((i) => i.invitedBy) } }, { projection: { name: 1 } }).toArray();
  const result: TeamInvite[] = mine.flatMap((invite) => {
    const h = docs.find((d) => d._id.equals(invite.hackathonId));
    const op = h?.operatives.find((o) => o.id === invite.operativeId);
    if (!h || !op) return [];
    return [
      {
        id: invite._id.toHexString(),
        hackathonId: h._id.toHexString(),
        hackathonTitle: h.title,
        teamName: h.teamName,
        role: op.role,
        invitedBy: inviters.find((u) => u._id.equals(invite.invitedBy))?.name ?? 'A teammate',
        createdAt: invite.createdAt.toISOString(),
      },
    ];
  });
  res.json({ invites: result });
});

// Accept a team invite from a friend with one click
invitesRouter.post('/by-id/:id/accept', requireUser('Not signed in'), async (req, res) => {
  const userId = currentUserId(res);
  const { users } = await collections();
  const user = await users.findOne({ _id: userId });
  if (!user || user.isDemo) {
    res.status(403).json({ error: DEMO });
    return;
  }
  const found = await findMyInvite(String(req.params.id), userId);
  if (!found) {
    res.status(404).json({ error: GONE });
    return;
  }
  res.json(await joinTeam(found.invite, found.hackathon, user));
});

// Decline a team invite from a friend: they come off the team list
invitesRouter.delete('/by-id/:id', requireUser('Not signed in'), async (req, res) => {
  const userId = currentUserId(res);
  const found = await findMyInvite(String(req.params.id), userId);
  if (!found) {
    res.status(404).json({ error: GONE });
    return;
  }
  const { hackathons, invites } = await collections();
  await hackathons.updateOne(
    { _id: found.hackathon._id },
    {
      $pull: { operatives: { id: found.invite.operativeId, invitePending: true } },
      $set: { updatedAt: new Date() },
      $inc: { version: 1 },
    }
  );
  await invites.deleteOne({ _id: found.invite._id });
  res.json({ ok: true });
});

// What the invite is for, shown before the person signs in
invitesRouter.get('/:token', async (req, res) => {
  const token = String(req.params.token);
  const found = await findInvite(token, clientIp(req));
  if (!found) {
    res.status(404).json({ error: readJoinCode(token) ? WRONG_CODE : INVALID });
    return;
  }
  res.json({
    hackathonTitle: found.hackathon.title,
    teamName: found.hackathon.teamName,
    inviterName: found.inviterName,
    // Nobody in particular for a join code
    email: found.invite?.email ?? null,
  });
});

// Join the team from the emailed link with the signed-in account. The link is single use
invitesRouter.post('/:token/accept', requireUser('Sign in to accept the invite.'), async (req, res) => {
  const token = String(req.params.token);
  const found = await findInvite(token, clientIp(req));
  if (!found) {
    res.status(404).json({ error: readJoinCode(token) ? WRONG_CODE : INVALID });
    return;
  }
  const { users } = await collections();
  const user = await users.findOne({ _id: currentUserId(res) });
  if (!user || user.isDemo) {
    res.status(403).json({ error: DEMO });
    return;
  }
  if (!found.invite) {
    const joined = await joinWithCode(found.hackathon, user);
    if (joined) res.json(joined);
    else res.status(409).json({ error: 'The team is full, or its code was just turned off. Ask the team lead.' });
    return;
  }
  const result = await joinTeam(found.invite, found.hackathon, user);
  // Opening the emailed link proves access to the invited address
  if (found.invite.email === user.email && !user.emailVerified) {
    await users.updateOne({ _id: user._id }, { $set: { emailVerified: true } });
  }
  res.json(result);
});

// Too many wrong join codes from one network
invitesRouter.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
  if (err instanceof TooManyCodes) tooMany(res, err.retryAfter, 'Too many wrong codes');
  else next(err);
});
