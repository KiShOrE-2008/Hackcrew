/*
 * Reminders for Discover listings people follow without adding them: 3 days and 1 day before registration closes
 * (or before the event starts, or submissions close, when it gives no registration date). Each is claimed on the
 * follower's entry before it is sent, so it goes out once however often this runs. The bell menu shows the same
 * thing from the data itself (routes/notifications.ts), for people without push.
 */
import { collections } from './db.js';
import type { EventDoc } from './models.js';
import { notify } from './push.js';

const DAY = 24 * 60 * 60 * 1000;
export const FOLLOW_DAYS = [3, 1];

/** The date a follower should act by, and what happens then; null once every date has passed */
export function followDate(e: Pick<EventDoc, 'registrationDeadline' | 'kickoffDate' | 'submissionDeadline'>, now: number) {
  // A registration date that has passed means it is too late to join, whatever comes after
  if (e.registrationDeadline) {
    return Date.parse(e.registrationDeadline) > now ? { at: e.registrationDeadline, label: 'Registration closes' } : null;
  }
  if (Date.parse(e.kickoffDate) > now) return { at: e.kickoffDate, label: 'It starts' };
  return Date.parse(e.submissionDeadline) > now ? { at: e.submissionDeadline, label: 'Submissions close' } : null;
}

export async function sendEventReminders(now = new Date()) {
  const { events } = await collections();
  const docs = await events
    .find({ 'followers.0': { $exists: true }, submissionDeadline: { $gt: now.toISOString() } })
    .limit(500)
    .toArray();
  let sent = 0;
  for (const e of docs) {
    const date = followDate(e, now.getTime());
    if (!date) continue;
    const daysLeft = (Date.parse(date.at) - now.getTime()) / DAY;
    const passed = FOLLOW_DAYS.filter((d) => daysLeft <= d);
    if (!passed.length) continue;
    // Only the nearest one is sent; one that was missed is marked done with it
    const key = `${date.at}|${Math.min(...passed)}`;
    const keys = passed.map((d) => `${date.at}|${d}`);
    for (const f of e.followers ?? []) {
      if (f.sent.includes(key)) continue;
      const claimed = await events.updateOne(
        { _id: e._id, followers: { $elemMatch: { userId: f.userId, sent: { $ne: key } } } },
        { $addToSet: { 'followers.$.sent': { $each: keys } } }
      );
      if (!claimed.modifiedCount) continue;
      const days = Math.max(1, Math.ceil(daysLeft));
      const reached = await notify([f.userId], {
        topic: 'deadlines',
        title: `${e.title}: ${date.label.toLowerCase()} ${days <= 1 ? 'within a day' : `in ${days} days`}`,
        body: 'You asked to be reminded. Register on its website, or add it to your hackathons.',
        url: '/discover',
        tag: `event-${e._id.toHexString()}`,
      });
      if (reached) sent++;
    }
  }
  return { checked: docs.length, sent };
}
