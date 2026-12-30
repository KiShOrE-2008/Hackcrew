import { collections } from './db.js';
import { reminderEmail } from './emails.js';
import { isDeliverable, sendMail } from './mailer.js';
import { DEFAULT_REMINDERS, type HackathonDoc } from './models.js';
import { notify } from './push.js';
import { moment, plain, postUpdate } from './discord.js';
import { openTasksText } from './whats-next.js';
import { sendActivityNudges } from './nudges.js';
import { sendEventReminders } from './event-reminders.js';

const DAY = 24 * 60 * 60 * 1000;

/**
 * Sends the reminder emails and device notifications that are due. Safe to run often and from several servers at once:
 * each reminder is claimed in the database before it is sent, so it goes out only once.
 */
export async function sendDueReminders(now = new Date()) {
  const { users, hackathons } = await collections();
  const horizon = new Date(now.getTime() + 31 * DAY).toISOString();
  const candidates = await hackathons
    .find({
      status: { $in: ['not_started', 'in_progress'] },
      'reminders.enabled': { $ne: false },
      submissionDeadline: { $gt: now.toISOString(), $lte: horizon },
    })
    .toArray();

  let sent = 0;
  for (const h of candidates) {
    const deadline = h.submissionDeadline!;
    const daysLeft = (new Date(deadline).getTime() - now.getTime()) / DAY;
    // The last day has its own alerts, by the hour
    await sendHourAlert(h, deadline, daysLeft * 24);
    const passed = (h.reminders?.daysBefore ?? DEFAULT_REMINDERS.daysBefore).filter((d) => daysLeft <= d);
    if (passed.length === 0) continue;

    // Only the nearest reminder is sent; earlier ones that were missed are marked done with it
    const nearest = Math.min(...passed);
    const key = `${deadline}|${nearest}`;
    const claimed = await hackathons.updateOne(
      { _id: h._id, remindersSent: { $ne: key } },
      { $addToSet: { remindersSent: { $each: passed.map((d) => `${deadline}|${d}`) } } }
    );
    if (claimed.modifiedCount === 0) continue;

    const recipients = await users
      .find({ _id: { $in: [h.ownerId, ...(h.memberIds ?? [])] }, isDemo: { $ne: true } }, { projection: { email: 1 } })
      .toArray();
    const to = recipients.map((u) => u.email).filter(isDeliverable);
    const emailed = to.length > 0 && (await sendMail(reminderEmail(to, h, Math.max(1, Math.ceil(daysLeft)))));
    const days = Math.max(1, Math.ceil(daysLeft));
    const open = h.tasks.filter((t) => !t.completed).length;
    // Within the last day the hour alert above has already told phones and Discord
    const near = daysLeft <= 1;
    const pushed = near ? 0 : await notify([h.ownerId, ...(h.memberIds ?? [])], {
      topic: 'deadlines',
      title: `${h.title} is due ${days <= 1 ? 'tomorrow' : `in ${days} days`}`,
      body: open ? `${open} ${open === 1 ? 'task' : 'tasks'} still open. Tap to see what is left.` : 'Every task is done. Time to submit?',
      url: `/dashboard/hackathons/${h._id.toHexString()}`,
      tag: `deadline-${h._id.toHexString()}`,
    });
    const posted = !near && await postUpdate(h, `⏰ **${plain(h.title)}** is due ${days <= 1 ? 'tomorrow' : `in ${days} days`}: ${moment(deadline)}, ${openTasksText(open)}.`);
    if (emailed || pushed > 0 || posted) sent++;
  }
  return { checked: candidates.length, sent };
}

const ALERT_HOURS = [24, 6, 3, 1];

/** Phone and Discord alerts 24, 6, 3 and 1 hour before the deadline; each is claimed first, so it is sent once */
async function sendHourAlert(h: HackathonDoc, deadline: string, hoursLeft: number) {
  const passed = ALERT_HOURS.filter((n) => hoursLeft <= n);
  if (!passed.length) return;
  const { hackathons } = await collections();
  const claimed = await hackathons.updateOne(
    { _id: h._id, remindersSent: { $ne: `${deadline}|h${Math.min(...passed)}` } },
    { $addToSet: { remindersSent: { $each: passed.map((n) => `${deadline}|h${n}`) } } }
  );
  if (!claimed.modifiedCount) return;
  // Said as it is, since a scheduler may run late
  const left = hoursLeft > 1 ? `${Math.round(hoursLeft)} hours` : `${Math.max(1, Math.round(hoursLeft * 60))} minutes`;
  const open = h.tasks.filter((t) => !t.completed).length;
  await notify([h.ownerId, ...(h.memberIds ?? [])], {
    topic: 'deadlines',
    title: `⏰ ${left} left: ${h.title}`,
    body: open ? `${open} ${open === 1 ? 'task' : 'tasks'} still open.` : 'Every task is done. Submit now.',
    url: `/dashboard/hackathons/${h._id.toHexString()}`,
    tag: `deadline-${h._id.toHexString()}`,
  });
  await postUpdate(h, `⏰ **${left} left** for ${plain(h.title)}: ${moment(deadline)}, ${openTasksText(open)}.`);
}

// 08:00 in India, when the daily scheduled run happens
const PLAN_FROM_UTC_MINUTES = 150;

/** Posts each connected team's open tasks, person by person, once a morning */
export async function sendMorningPlans(now = new Date()) {
  if (now.getUTCHours() * 60 + now.getUTCMinutes() < PLAN_FROM_UTC_MINUTES) return 0;
  const day = now.toISOString().slice(0, 10);
  const { hackathons } = await collections();
  const boards = await hackathons
    .find({ status: { $in: ['not_started', 'in_progress'] }, discord: { $exists: true }, 'discord.planDay': { $ne: day }, 'reminders.enabled': { $ne: false } })
    .toArray();
  let sent = 0;
  for (const h of boards) {
    const open = h.tasks.filter((t) => !t.completed);
    if (!open.length || (h.submissionDeadline && h.submissionDeadline < now.toISOString())) continue;
    const claimed = await hackathons.updateOne({ _id: h._id, 'discord.planDay': { $ne: day } }, { $set: { 'discord.planDay': day } });
    if (!claimed.modifiedCount) continue;
    // Never a whole email address, which is what an invited teammate may be listed under
    const names = new Map(h.operatives.map((o) => [o.id, o.name.split('@')[0]]));
    const byPerson = new Map<string, string[]>();
    for (const t of open) {
      const who = (t.assigneeId && names.get(t.assigneeId)) || 'Nobody yet';
      byPerson.set(who, [...(byPerson.get(who) ?? []), `${t.stuck ? '🆘 ' : ''}${plain(t.title, 60)}`]);
    }
    const lines = [...byPerson].slice(0, 10).map(([who, list]) => `**${plain(who, 30)}**: ${list.slice(0, 3).join(', ')}${list.length > 3 ? ` and ${list.length - 3} more` : ''}`);
    if (await postUpdate(h, [`☀️ **Today on ${plain(h.title)}**`, ...lines].join('\n'))) sent++;
  }
  return sent;
}

/** Runs the reminder check on a timer inside the server process */
export function startReminderTimer(intervalMinutes: number) {
  if (!intervalMinutes || intervalMinutes <= 0) return;
  const run = () => {
    sendDueReminders().catch((err) => console.error('Reminder check failed:', err instanceof Error ? err.message : err));
    sendEventReminders().catch((err) => console.error('Discover reminders failed:', err instanceof Error ? err.message : err));
    sendMorningPlans().catch((err) => console.error('Morning plan failed:', err instanceof Error ? err.message : err));
    sendActivityNudges().catch((err) => console.error('Activity notifications failed:', err instanceof Error ? err.message : err));
  };
  setTimeout(run, 10_000);
  setInterval(run, intervalMinutes * 60 * 1000).unref();
}
