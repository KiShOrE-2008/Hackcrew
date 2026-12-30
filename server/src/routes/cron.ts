import { Router } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { env } from '../env.js';
import { botInviteUrl, discordReady } from '../discord.js';
import { sendDueReminders, sendMorningPlans } from '../reminders.js';
import { sendActivityNudges } from '../nudges.js';
import { sendEventReminders } from '../event-reminders.js';

// For hosts that put the server to sleep: a scheduled job can call this to send due reminders
export const cronRouter = Router();

function authorized(header: string | undefined) {
  if (!env.cronSecret || !header?.startsWith('Bearer ')) return false;
  const given = Buffer.from(header.slice('Bearer '.length));
  const expected = Buffer.from(env.cronSecret);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

// POST from any scheduler (cron-job.org, GitHub Actions); GET is how Vercel Cron calls it, with the same secret
cronRouter.all('/reminders', async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  if (!authorized(req.headers.authorization)) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  // Weekly summaries, streak nudges and Discover reminders ride along, so no second schedule is needed
  const [reminders, nudges, events, plans] = await Promise.all([sendDueReminders(), sendActivityNudges(), sendEventReminders(), sendMorningPlans()]);
  // Discord learns new commands within a day of a deploy, even if nobody asks for a code
  if (discordReady()) await botInviteUrl().catch((err) => console.error('Discord setup failed:', err instanceof Error ? err.message : err));
  res.json({ ...reminders, nudges, events, plans });
});
