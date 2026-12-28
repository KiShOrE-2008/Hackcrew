/*
 * A small admin page for whoever runs the site: sign-ups and totals, and the Discover listings people reported,
 * to clear or remove. Open only to verified accounts listed in ADMIN_EMAILS; everyone else gets a 404.
 */
import { Router, type NextFunction, type Request, type Response } from 'express';
import { ObjectId } from 'mongodb';
import { collections } from '../db.js';
import { currentUserId, requireUser } from '../auth-middleware.js';
import { isAdmin } from '../models.js';
import { notifyOldApps, oldAppCounts, pushReady } from '../push.js';
// Written by `npm run android:publish`, and deployed together with the APK it describes
import published from '../../../client/public/download/hackcrew.json' with { type: 'json' };

export const adminRouter = Router();
adminRouter.use(requireUser('Not signed in'));

const DAY = 24 * 60 * 60 * 1000;
const SIGNUP_DAYS = 30;

async function requireAdmin(_req: Request, res: Response, next: NextFunction) {
  const { users } = await collections();
  const user = await users.findOne({ _id: currentUserId(res) }, { projection: { email: 1, emailVerified: 1, isDemo: 1 } });
  if (!user || !isAdmin(user)) {
    res.status(404).json({ error: 'Not found' });
    return;
  }
  next();
}
adminRouter.use(requireAdmin);

// Totals, and accounts made each day over the last month (demo accounts left out)
adminRouter.get('/overview', async (_req, res) => {
  const { users, hackathons, projects, events } = await collections();
  const since = new Date(Date.now() - SIGNUP_DAYS * DAY);
  const real = { isDemo: { $ne: true } };
  const [accounts, demos, hackathonCount, projectCount, listings, perDay] = await Promise.all([
    users.countDocuments(real),
    users.countDocuments({ isDemo: true }),
    hackathons.countDocuments({ expiresAt: { $exists: false } }),
    projects.countDocuments({ expiresAt: { $exists: false } }),
    events.countDocuments({ submissionDeadline: { $gt: new Date().toISOString() } }),
    users
      .aggregate<{ _id: string; n: number }>([
        { $match: { ...real, createdAt: { $gte: since } } },
        { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }, n: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ])
      .toArray(),
  ]);
  const byDay = new Map(perDay.map((d) => [d._id, d.n]));
  const signups = Array.from({ length: SIGNUP_DAYS }, (_, i) => {
    const day = new Date(Date.now() - (SIGNUP_DAYS - 1 - i) * DAY).toISOString().slice(0, 10);
    return { day, count: byDay.get(day) ?? 0 };
  });
  res.json({ accounts, demoAccounts: demos, hackathons: hackathonCount, projects: projectCount, listings, signups });
});

// Phones with an older Android app than the published one
const appUpdate = async () => ({ version: published.version, ready: pushReady().fcm, ...(await oldAppCounts(published.version)) });

adminRouter.get('/app-update', async (_req, res) => {
  res.json(await appUpdate());
});

// Tell them; each phone is told once per version
adminRouter.post('/app-update', async (_req, res) => {
  if (!pushReady().fcm) {
    res.status(503).json({ error: 'Phone notifications are not set up on this server yet.' });
    return;
  }
  const sent = await notifyOldApps(published.version);
  res.json({ ...(await appUpdate()), sent });
});

// Reported Discover listings, most reported first
adminRouter.get('/reports', async (_req, res) => {
  const { events, users } = await collections();
  const docs = await events.find({ 'reports.0': { $exists: true } }).limit(100).toArray();
  const listers = await users
    .find({ _id: { $in: docs.map((d) => d.listedBy) } }, { projection: { name: 1, email: 1 } })
    .toArray();
  const who = new Map(listers.map((u) => [u._id.toHexString(), u]));
  res.json({
    reports: docs
      .map((e) => ({
        id: e._id.toHexString(),
        title: e.title,
        websiteLink: e.websiteLink,
        submissionDeadline: e.submissionDeadline,
        listedBy: who.get(e.listedBy.toHexString())?.name ?? 'Unknown',
        listedByEmail: who.get(e.listedBy.toHexString())?.email ?? '',
        reports: (e.reports ?? []).length,
        reasons: [...new Set((e.reports ?? []).map((r) => r.reason))],
        lastReportedAt: (e.reports ?? []).map((r) => r.at).sort((a, b) => b.getTime() - a.getTime())[0]?.toISOString() ?? null,
      }))
      .sort((a, b) => b.reports - a.reports),
  });
});

// The listing is fine: clear its reports so it shows again
adminRouter.post('/events/:id/clear', async (req, res) => {
  if (!ObjectId.isValid(req.params.id)) {
    res.status(404).json({ error: 'Not found' });
    return;
  }
  const { events } = await collections();
  await events.updateOne({ _id: new ObjectId(req.params.id) }, { $unset: { reports: '' } });
  res.json({ ok: true });
});

// Remove a listing; hackathons people already added from it stay theirs
adminRouter.delete('/events/:id', async (req, res) => {
  if (!ObjectId.isValid(req.params.id)) {
    res.status(404).json({ error: 'Not found' });
    return;
  }
  const { events, hackathons } = await collections();
  const removed = await events.findOneAndDelete({ _id: new ObjectId(req.params.id) });
  if (removed) await hackathons.updateOne({ _id: removed.hackathonId }, { $unset: { listedEventId: '' } });
  res.json({ ok: true });
});
