/*
 * The friends leaderboard: hackathons, wins and streaks among friends. People join it themselves, and see only
 * friends who joined too. Numbers are counted as a public profile would show them, so hackathons someone hid and
 * projects they did not choose to show never add to what friends see.
 */
import { Router } from 'express';
import { ObjectId } from 'mongodb';
import { z } from 'zod';
import { collections } from '../db.js';
import { currentUserId } from '../auth-middleware.js';
import type { UserDoc } from '../models.js';
import { streaksOf } from '../activity.js';
import { localDay, safeTimeZone } from '../heatmap-svg.js';
import { friendsOf } from './friends.js';
import { publicParts } from './profile.js';
import type { LeaderboardRow } from '../../../client/src/lib/types.js';

/** Mounted on /api/friends after its sign-in check (see app.ts) */
export const leaderboardRouter = Router();
const MAX_ROWS = 50;

async function rowFor(user: UserDoc, viewer: ObjectId): Promise<LeaderboardRow> {
  const { visible, activity } = await publicParts(user);
  const zone = safeTimeZone(user.timeZone);
  const days = new Set(activity.map((a) => localDay(new Date(a.at), zone)));
  for (const h of visible) if (h.submittedAt) days.add(localDay(new Date(h.submittedAt), zone));
  const streaks = streaksOf(days, localDay(new Date(), zone));
  return {
    userId: user._id.toHexString(),
    name: user.name,
    username: user.handle ?? '',
    profilePublic: Boolean(user.profilePublic),
    isMe: user._id.equals(viewer),
    hackathons: visible.length,
    wins: visible.filter((h) => h.result.outcome === 'winner').length,
    currentStreak: streaks.current,
    longestStreak: streaks.longest,
  };
}

leaderboardRouter.get('/leaderboard', async (_req, res) => {
  const viewer = currentUserId(res);
  const { users } = await collections();
  const me = await users.findOne({ _id: viewer });
  if (!me?.onLeaderboard) {
    res.json({ joined: false, rows: [] });
    return;
  }
  const friends = await friendsOf(viewer);
  const joined = await users
    .find({ _id: { $in: friends.map((f) => new ObjectId(f.userId)) }, onLeaderboard: true })
    .limit(MAX_ROWS)
    .toArray();
  res.json({ joined: true, rows: await Promise.all([me, ...joined].map((u) => rowFor(u, viewer))) });
});

leaderboardRouter.put('/leaderboard', async (req, res) => {
  const parsed = z.object({ joined: z.boolean() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Could not change that.' });
    return;
  }
  const { users } = await collections();
  await users.updateOne({ _id: currentUserId(res), isDemo: { $ne: true } }, { $set: { onLeaderboard: parsed.data.joined } });
  res.json({ joined: parsed.data.joined });
});
