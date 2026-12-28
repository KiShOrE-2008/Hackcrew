/*
 * "When are we free?": every member marks the hours they can work, and the page works out when the whole team can
 * (client/src/lib/freeTime.ts). Times are minutes since 1970, so teammates in different time zones line up.
 * Mounted on /api/hackathons after its sign-in check.
 */
import { Router, type Response } from 'express';
import { ObjectId } from 'mongodb';
import { z } from 'zod';
import { collections } from '../db.js';
import { currentUserId } from '../auth-middleware.js';
import { accessFilter, type HackathonDoc } from '../models.js';
import type { FreeRange, TeammateHours } from '../../../client/src/lib/types.js';

export const availabilityRouter = Router();

const DAY = 24 * 60;
// How far ahead hours can be marked, and how many separate stretches
const MAX_DAYS_AHEAD = 60;
const rangesSchema = z.object({
  ranges: z
    .array(
      z
        .tuple([z.number().int().min(0).multipleOf(15), z.number().int().min(0).multipleOf(15)])
        .refine(([start, end]) => end > start, 'A stretch of time must end after it starts.')
    )
    .max(500, 'That is too many separate times.'),
});

/** Sorted, with touching and overlapping stretches joined, and without days that are over or too far ahead */
export function tidyRanges(ranges: FreeRange[], now = Date.now()): FreeRange[] {
  const today = Math.floor(now / 60_000);
  const from = today - DAY;
  const to = today + MAX_DAYS_AHEAD * DAY;
  const out: FreeRange[] = [];
  for (const [start, end] of [...ranges].sort((a, b) => a[0] - b[0])) {
    if (end <= from || start >= to) continue;
    const last = out.at(-1);
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else out.push([start, end]);
  }
  return out;
}

async function find(id: string, res: Response) {
  const { hackathons } = await collections();
  const doc = ObjectId.isValid(id) ? await hackathons.findOne({ _id: new ObjectId(id), ...accessFilter(currentUserId(res)) }) : null;
  if (!doc) res.status(404).json({ error: 'Hackathon not found.' });
  return doc;
}

/** Only people who have joined: someone invited has no account here to mark hours with */
function teamHours(doc: HackathonDoc, viewer: ObjectId): TeammateHours[] {
  const me = viewer.toHexString();
  return doc.operatives.flatMap((o) =>
    o.userId && !o.invitePending
      ? [{ operativeId: o.id, name: o.name, isMe: o.userId === me, ranges: doc.availability?.[o.userId] ?? null }]
      : []
  );
}

availabilityRouter.get('/:id/availability', async (req, res) => {
  const doc = await find(req.params.id, res);
  if (doc) res.json({ people: teamHours(doc, currentUserId(res)) });
});

// Your own hours, replacing what you had marked
availabilityRouter.put('/:id/availability', async (req, res) => {
  const parsed = rangesSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0].message });
    return;
  }
  const doc = await find(req.params.id, res);
  if (!doc) return;
  const { hackathons } = await collections();
  const updated = await hackathons.findOneAndUpdate(
    { _id: doc._id, ...accessFilter(currentUserId(res)) },
    { $set: { [`availability.${currentUserId(res).toHexString()}`]: tidyRanges(parsed.data.ranges) } },
    { returnDocument: 'after' }
  );
  if (!updated) {
    res.status(404).json({ error: 'Hackathon not found.' });
    return;
  }
  res.json({ people: teamHours(updated, currentUserId(res)) });
});
