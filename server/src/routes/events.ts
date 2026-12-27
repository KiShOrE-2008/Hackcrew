/*
 * Hackathon discovery: teams list the upcoming hackathons they are tracking, and anyone signed in can browse the
 * list and add one to their own hackathons in a click. A listing carries only what an organiser publishes (name,
 * track, dates, mode, website), copied from the team's hackathon when it is listed and refreshed when they list it
 * again; never the team, problem statement or tasks. Listings drop off the page once their deadline has passed.
 */
import { Router } from 'express';
import { z } from 'zod';
import { ObjectId } from 'mongodb';
import { collections } from '../db.js';
import { currentUserId, requireUser } from '../auth-middleware.js';
import { accessFilter, toHackathonDocs, toHackathonView, type EventDoc, type HackathonDoc } from '../models.js';
import { limitByIp } from '../rate-limit.js';
import type { DiscoverEvent } from '../../../client/src/lib/types.js';

export const eventsRouter = Router();
eventsRouter.use(requireUser('Sign in to discover hackathons.'));

const NOT_FOUND = 'This listing was removed or has ended.';
const MAX_LISTED = 100;
// A listing this many people reported stays hidden from everyone but its lister until an admin looks at it
export const HIDE_AFTER_REPORTS = 3;
// Against one person filling the page: a few listings an hour from one network
const LISTINGS_IP = { name: 'event-listings', max: 10, windowMs: 60 * 60 * 1000 };

function toView(e: EventDoc, viewer: ObjectId, added: Map<string, string>): DiscoverEvent {
  return {
    id: e._id.toHexString(),
    title: e.title,
    domain: e.domain,
    mode: e.mode,
    websiteLink: e.websiteLink,
    kickoffDate: e.kickoffDate,
    registrationDeadline: e.registrationDeadline,
    submissionDeadline: e.submissionDeadline,
    finalPresentationDate: e.finalPresentationDate,
    added: e.addedBy.length,
    mine: e.listedBy.equals(viewer),
    reported: (e.reports ?? []).some((r) => r.userId.equals(viewer)),
    following: (e.followers ?? []).some((f) => f.userId.equals(viewer)),
    addedHackathonId: added.get(e._id.toHexString()) ?? null,
  };
}

/** Which listings the viewer already has a hackathon from: listing id -> their hackathon id */
async function addedByViewer(viewer: ObjectId) {
  const { hackathons } = await collections();
  const docs = await hackathons
    .find({ ...accessFilter(viewer), fromEventId: { $exists: true } }, { projection: { fromEventId: 1 } })
    .toArray();
  return new Map(docs.filter((d) => d.fromEventId).map((d) => [d.fromEventId!, d._id.toHexString()]));
}

// Upcoming listings, soonest deadline first; ?q= matches the name or track
eventsRouter.get('/', async (req, res) => {
  const viewer = currentUserId(res);
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 60) : '';
  const pattern = q && new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const { events } = await collections();
  const docs = await events
    .find({
      submissionDeadline: { $gt: new Date().toISOString() },
      $and: [
        { $or: [{ [`reports.${HIDE_AFTER_REPORTS - 1}`]: { $exists: false } }, { listedBy: viewer }] },
        ...(pattern ? [{ $or: [{ title: pattern }, { domain: pattern }] }] : []),
      ],
    })
    .sort({ submissionDeadline: 1 })
    .limit(MAX_LISTED)
    .toArray();
  const added = await addedByViewer(viewer);
  res.json({ events: docs.map((e) => toView(e, viewer, added)) });
});

/**
 * Keeps a listing in step with the hackathon it was listed from: the team lead's edits show on the Discover page,
 * and a deleted hackathon, or one that lost its deadline or website, comes off it
 */
export async function syncListing(h: HackathonDoc, deleted = false) {
  if (!h.listedEventId || !ObjectId.isValid(h.listedEventId)) return;
  const { events, hackathons } = await collections();
  const fields = deleted ? null : listingFields(h);
  if (!fields || typeof fields === 'string') {
    await events.deleteOne({ _id: new ObjectId(h.listedEventId), hackathonId: h._id });
    if (!deleted) await hackathons.updateOne({ _id: h._id }, { $unset: { listedEventId: '' } });
    return;
  }
  await events.updateOne({ _id: new ObjectId(h.listedEventId), hackathonId: h._id }, { $set: { ...fields, updatedAt: new Date() } });
}

/** The public part of a hackathon, or why it cannot be listed */
function listingFields(h: HackathonDoc) {
  if (!h.submissionDeadline || new Date(h.submissionDeadline) <= new Date()) return 'Only hackathons with a deadline still to come can be listed.';
  if (!h.websiteLink) return "Add the event's website (Edit details) so people can register.";
  return {
    title: h.title,
    domain: h.domain,
    mode: h.mode,
    websiteLink: h.websiteLink,
    kickoffDate: h.kickoffDate,
    registrationDeadline: h.registrationDeadline ?? null,
    submissionDeadline: h.submissionDeadline,
    finalPresentationDate: h.finalPresentationDate ?? null,
  };
}

// List one of your hackathons on the Discover page, or refresh its listing from the latest details
eventsRouter.post('/from-hackathon/:id', limitByIp(LISTINGS_IP, 'Too many listings from this network'), async (req, res) => {
  const viewer = currentUserId(res);
  const { users, hackathons, events } = await collections();
  const user = await users.findOne({ _id: viewer }, { projection: { isDemo: 1 } });
  if (user?.isDemo) {
    res.status(403).json({ error: 'Demo accounts cannot list hackathons. Create an account to share one.' });
    return;
  }
  const id = String(req.params.id);
  if (!ObjectId.isValid(id)) {
    res.status(404).json({ error: 'Hackathon not found.' });
    return;
  }
  // Only the team lead lists it, so the details shown are the ones they keep up to date
  const h = await hackathons.findOne({ _id: new ObjectId(id), ownerId: viewer });
  if (!h) {
    res.status(404).json({ error: 'Only the team lead can list this hackathon.' });
    return;
  }
  // Added from someone else's listing: that listing is already there
  if (h.fromEventId) {
    res.status(409).json({ error: 'This hackathon came from the Discover page, so it is already listed there.' });
    return;
  }
  const fields = listingFields(h);
  if (typeof fields === 'string') {
    res.status(400).json({ error: fields });
    return;
  }
  const now = new Date();
  const event = await events.findOneAndUpdate(
    { hackathonId: h._id },
    { $set: { ...fields, updatedAt: now }, $setOnInsert: { listedBy: viewer, addedBy: [], createdAt: now } },
    { upsert: true, returnDocument: 'after' }
  );
  await hackathons.updateOne({ _id: h._id }, { $set: { listedEventId: event!._id.toHexString() } });
  res.json({ event: toView(event!, viewer, await addedByViewer(viewer)) });
});

// Ask for a reminder before registration closes, without adding the hackathon; { on: false } stops it
eventsRouter.put('/:id/follow', async (req, res) => {
  const viewer = currentUserId(res);
  const parsed = z.object({ on: z.boolean() }).safeParse(req.body);
  if (!parsed.success || !ObjectId.isValid(req.params.id)) {
    res.status(400).json({ error: 'Could not change the reminder.' });
    return;
  }
  const { events } = await collections();
  const _id = new ObjectId(req.params.id);
  if (!(await events.findOne({ _id, submissionDeadline: { $gt: new Date().toISOString() } }, { projection: { _id: 1 } }))) {
    res.status(404).json({ error: NOT_FOUND });
    return;
  }
  if (parsed.data.on) {
    await events.updateOne({ _id, 'followers.userId': { $ne: viewer } }, { $push: { followers: { userId: viewer, sent: [] } } });
  } else {
    await events.updateOne({ _id }, { $pull: { followers: { userId: viewer } } });
  }
  res.json({ following: parsed.data.on });
});

const reportSchema = z.object({ reason: z.enum(['spam', 'wrong', 'other']).default('other') });

// Report a listing as spam or wrong; each person once
eventsRouter.post('/:id/report', async (req, res) => {
  const viewer = currentUserId(res);
  const parsed = reportSchema.safeParse(req.body ?? {});
  if (!parsed.success || !ObjectId.isValid(req.params.id)) {
    res.status(400).json({ error: 'Could not send the report.' });
    return;
  }
  const { events } = await collections();
  const done = await events.updateOne(
    { _id: new ObjectId(req.params.id), listedBy: { $ne: viewer }, 'reports.userId': { $ne: viewer } },
    { $push: { reports: { userId: viewer, reason: parsed.data.reason, at: new Date() } } }
  );
  if (!done.matchedCount) {
    res.status(404).json({ error: 'You already reported this listing, or it is yours.' });
    return;
  }
  res.json({ ok: true });
});

// Take your listing off the Discover page; hackathons people already added stay theirs
eventsRouter.delete('/:id', async (req, res) => {
  const viewer = currentUserId(res);
  if (!ObjectId.isValid(req.params.id)) {
    res.status(404).json({ error: NOT_FOUND });
    return;
  }
  const { events, hackathons } = await collections();
  const removed = await events.findOneAndDelete({ _id: new ObjectId(req.params.id), listedBy: viewer });
  if (!removed) {
    res.status(404).json({ error: NOT_FOUND });
    return;
  }
  await hackathons.updateOne({ _id: removed.hackathonId }, { $unset: { listedEventId: '' } });
  res.json({ ok: true });
});

// Add a listing to your own hackathons, as a new hackathon with you as team lead; once per listing
eventsRouter.post('/:id/add', async (req, res) => {
  const viewer = currentUserId(res);
  if (!ObjectId.isValid(req.params.id)) {
    res.status(404).json({ error: NOT_FOUND });
    return;
  }
  const { users, hackathons, events } = await collections();
  const event = await events.findOne({ _id: new ObjectId(req.params.id), submissionDeadline: { $gt: new Date().toISOString() } });
  if (!event) {
    res.status(404).json({ error: NOT_FOUND });
    return;
  }
  const already = (await addedByViewer(viewer)).get(event._id.toHexString());
  if (already) {
    res.status(409).json({ error: 'It is already in your hackathons.', hackathonId: already });
    return;
  }
  const user = await users.findOne({ _id: viewer });
  const [doc] = toHackathonDocs(
    [
      {
        title: event.title,
        teamName: `${user?.name.split(' ')[0] ?? 'My'}'s team`,
        domain: event.domain,
        psId: '',
        problemStatement: '',
        status: 'not_started',
        priority: 'medium',
        completion: 0,
        timeRemaining: '',
        kickoffDate: event.kickoffDate,
        registrationDeadline: event.registrationDeadline,
        submissionDeadline: event.submissionDeadline,
        shortlistDate: null,
        finalPresentationDate: event.finalPresentationDate,
        bannerImage: '',
        mode: event.mode,
        websiteLink: event.websiteLink,
        operatives: [
          {
            id: `op-${viewer.toHexString()}`,
            name: user?.name ?? 'You',
            email: user?.isDemo ? '' : (user?.email ?? ''),
            role: 'Team lead',
            avatar: '',
            userId: viewer.toHexString(),
            invitePending: false,
            joinedAt: new Date().toISOString(),
          },
        ],
        tasks: [],
        submission: { repoUrl: '', demoVideoUrl: '', deckUrl: '', projectUrl: '' },
        result: { outcome: 'pending', placement: '', prize: '', notes: '' },
        retro: { wentWell: '', change: '', judgeNotes: '', scores: [] },
        reminders: { enabled: true, daysBefore: [7, 3, 1] },
        fromEventId: event._id.toHexString(),
      },
    ],
    viewer,
    user?.expiresAt
  );
  await hackathons.insertOne(doc);
  await events.updateOne({ _id: event._id }, { $addToSet: { addedBy: viewer } });
  res.status(201).json({ hackathon: toHackathonView(doc, viewer) });
});
