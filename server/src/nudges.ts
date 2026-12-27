/*
 * Activity notifications, for people who switched the "Your activity" topic on:
 *   - on Monday mornings, a summary of the past week (skipped when the week was empty)
 *   - on a day with nothing done yet while a streak of 2 or more days is running, a nudge to keep it going
 *   - each morning, for a team lead, what each teammate got done the day before on their running hackathons
 *
 * Days and hours follow each person's own time zone (sent by their browser), so this can run at any interval: from
 * the daily Vercel cron, an hourly scheduler or the in-process timer. Each note is claimed on the user before it
 * is sent, so it goes out once however often or in how many places this runs.
 */
import { collections } from './db.js';
import { localDay, safeTimeZone } from './heatmap-svg.js';
import { notify } from './push.js';
import { loadProfile, profileActivity } from './routes/profile.js';
import { teamActivityOf } from './activity.js';
import type { UserDoc } from './models.js';

const DAY = 24 * 60 * 60 * 1000;
// Nothing before this local hour
const EARLIEST_HOUR = 8;
const KEEP_SENT = 30;
const MAX_USERS = 500;

function localHourAndWeekday(at: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', hourCycle: 'h23', weekday: 'short' }).formatToParts(at);
  return {
    hour: Number(parts.find((p) => p.type === 'hour')?.value ?? 0),
    weekday: parts.find((p) => p.type === 'weekday')?.value ?? '',
  };
}

const shiftDay = (key: string, days: number) => new Date(Date.parse(`${key}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** Claims a note on the user; false if it was already sent */
async function claim(user: UserDoc, key: string) {
  const { users } = await collections();
  const done = await users.updateOne(
    { _id: user._id, nudgesSent: { $ne: key } },
    { $push: { nudgesSent: { $each: [key], $slice: -KEEP_SENT } } }
  );
  return done.modifiedCount === 1;
}

export async function sendActivityNudges(now = new Date()) {
  const { users, pushDevices } = await collections();
  const withDevices = await pushDevices.distinct('userId');
  const people = await users
    .find({ _id: { $in: withDevices }, 'notificationPrefs.activity': true, isDemo: { $ne: true } })
    .limit(MAX_USERS)
    .toArray();

  let sent = 0;
  for (const user of people) {
    const timeZone = safeTimeZone(user.timeZone);
    const { hour, weekday } = localHourAndWeekday(now, timeZone);
    if (hour < EARLIEST_HOUR) continue;
    const today = localDay(now, timeZone);

    const { hackathonDocs, projectDocs, list } = await loadProfile(user);
    const events = profileActivity(user, hackathonDocs, projectDocs);
    const days = new Map<string, { tasks: number; updates: number; commits: number }>();
    for (const e of events) {
      const key = localDay(new Date(e.at), timeZone);
      const day = days.get(key) ?? { tasks: 0, updates: 0, commits: 0 };
      if (e.kind === 'task') day.tasks++;
      else if (e.kind === 'commit') day.commits++;
      else day.updates++;
      days.set(key, day);
    }
    // A submission counts as a day's work too
    for (const h of list) {
      const key = h.submittedAt && localDay(new Date(h.submittedAt), timeZone);
      if (key && !days.has(key)) days.set(key, { tasks: 0, updates: 0, commits: 0 });
    }

    if (weekday === 'Mon') {
      const week = Array.from({ length: 7 }, (_, i) => days.get(shiftDay(today, -7 + i)));
      const active = week.filter(Boolean).length;
      const total = { tasks: 0, updates: 0, commits: 0 };
      for (const d of week) {
        total.tasks += d?.tasks ?? 0;
        total.updates += d?.updates ?? 0;
        total.commits += d?.commits ?? 0;
      }
      if (active > 0 && (await claim(user, `week:${today}`))) {
        const parts = [
          total.tasks ? `${plural(total.tasks, 'task')} done` : '',
          total.updates ? plural(total.updates, 'project update') : '',
          total.commits ? plural(total.commits, 'commit') : '',
        ].filter(Boolean);
        const reached = await notify([user._id], {
          topic: 'activity',
          title: `Last week: ${plural(active, 'active day')}`,
          body: `${parts.join(', ') || 'Keep it up'}. See your heatmap.`,
          url: '/profile',
          tag: 'weekly-summary',
        });
        if (reached) sent++;
      }
    }

    // A streak running up to yesterday, with nothing yet today
    if (!days.has(today)) {
      let streak = 0;
      for (let key = shiftDay(today, -1); days.has(key); key = shiftDay(key, -1)) streak++;
      if (streak >= 2 && (await claim(user, `streak:${today}`))) {
        const reached = await notify([user._id], {
          topic: 'activity',
          title: `Keep your ${streak}-day streak going`,
          body: 'Tick off a task, move a card or push a commit today.',
          url: '/tasks',
          tag: 'streak',
        });
        if (reached) sent++;
      }
    }
    // Yesterday on each running hackathon this person leads, when the team did anything
    const yesterday = shiftDay(today, -1);
    for (const h of hackathonDocs) {
      if (!h.ownerId.equals(user._id) || (h.memberIds ?? []).length === 0) continue;
      const started = localDay(new Date(h.kickoffDate), timeZone) <= yesterday;
      const open = !h.submissionDeadline || localDay(new Date(h.submissionDeadline), timeZone) >= yesterday;
      if (!started || !open) continue;
      const events = (await teamActivityOf(h, user._id)).filter((e) => localDay(new Date(e.at), timeZone) === yesterday);
      if (!events.length) continue;
      const byPerson = new Map<string, { tasks: number; updates: number; commits: number }>();
      for (const e of events) {
        const p = byPerson.get(e.operativeId) ?? { tasks: 0, updates: 0, commits: 0 };
        if (e.kind === 'task') p.tasks++;
        else if (e.kind === 'commit') p.commits++;
        else p.updates++;
        byPerson.set(e.operativeId, p);
      }
      const nameOf = (id: string) => h.operatives.find((o) => o.id === id)?.name.split(' ')[0] ?? 'Someone';
      const lines = [...byPerson].map(([id, p]) =>
        `${nameOf(id)}: ${[p.tasks && plural(p.tasks, 'task'), p.updates && plural(p.updates, 'update'), p.commits && plural(p.commits, 'commit')].filter(Boolean).join(', ')}`
      );
      if (!(await claim(user, `team:${h._id.toHexString()}:${today}`))) continue;
      const reached = await notify([user._id], {
        topic: 'activity',
        title: `Yesterday on ${h.title}`,
        body: lines.join(' · '),
        url: `/dashboard/hackathons/${h._id.toHexString()}`,
        tag: `team-${h._id.toHexString()}`,
      });
      if (reached) sent++;
    }
  }
  return { checked: people.length, sent };
}
