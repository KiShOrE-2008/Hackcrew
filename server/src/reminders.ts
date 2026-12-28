import { collections } from './db.js';
import { reminderEmail } from './emails.js';
import { isDeliverable, sendMail } from './mailer.js';
import { DEFAULT_REMINDERS } from './models.js';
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
    const pushed = await notify([h.ownerId, ...(h.memberIds ?? [])], {
      topic: 'deadlines',
      title: `${h.title} is due ${days <= 1 ? 'tomorrow' : `in ${days} days`}`,
      body: open ? `${open} ${open === 1 ? 'task' : 'tasks'} still open. Tap to see what is left.` : 'Every task is done. Time to submit?',
      url: `/dashboard/hackathons/${h._id.toHexString()}`,
      tag: `deadline-${h._id.toHexString()}`,
    });
    const posted = await postUpdate(h, `⏰ **${plain(h.title)}** is due ${days <= 1 ? 'tomorrow' : `in ${days} days`}: ${moment(deadline)}, ${openTasksText(open)}.`);
    if (emailed || pushed > 0 || posted) sent++;
  }
  return { checked: candidates.length, sent };
}

/** Runs the reminder check on a timer inside the server process */
export function startReminderTimer(intervalMinutes: number) {
  if (!intervalMinutes || intervalMinutes <= 0) return;
  const run = () => {
    sendDueReminders().catch((err) => console.error('Reminder check failed:', err instanceof Error ? err.message : err));
    sendEventReminders().catch((err) => console.error('Discover reminders failed:', err instanceof Error ? err.message : err));
    sendActivityNudges().catch((err) => console.error('Activity notifications failed:', err instanceof Error ? err.message : err));
  };
  setTimeout(run, 10_000);
  setInterval(run, intervalMinutes * 60 * 1000).unref();
}
