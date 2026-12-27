/*
 * A calendar subscription: one private link that Google Calendar, Apple Calendar or Outlook keep checking, so
 * changed deadlines and new hackathons show up there by themselves (unlike the one-off .ics download). The link
 * holds a secret; only its hash is stored, so it is shown once, and making a new one turns the old one off.
 */
import { Router } from 'express';
import { collections } from '../db.js';
import { currentUserId, requireUser } from '../auth-middleware.js';
import { accessFilter } from '../models.js';
import { buildCalendar } from '../calendar.js';
import { hashToken, newRawToken } from '../tokens.js';
import { env } from '../env.js';

export const calendarRouter = Router();

const feedUrl = (token: string) => `${env.appUrl}/api/calendar/${token}.ics`;

// The calendar itself, for calendar apps; no sign-in, the secret in the address is the key
calendarRouter.get('/:token.ics', async (req, res) => {
  const token = req.params.token;
  const { users, hackathons } = await collections();
  const user = /^[\w-]{20,100}$/.test(token) ? await users.findOne({ calendarTokenHash: hashToken(token) }, { projection: { _id: 1 } }) : null;
  if (!user) {
    res.status(404).type('text/plain').send('This calendar link was turned off. Make a new one in Hackcrew.');
    return;
  }
  const docs = await hackathons.find(accessFilter(user._id)).toArray();
  res
    .type('text/calendar; charset=utf-8')
    .set('Cache-Control', 'private, max-age=900')
    .set('X-Robots-Tag', 'noindex')
    .send(buildCalendar('Hackcrew deadlines', docs));
});

// Whether a subscription link exists
calendarRouter.get('/feed', requireUser('Not signed in'), async (_req, res) => {
  const { users } = await collections();
  const user = await users.findOne({ _id: currentUserId(res) }, { projection: { calendarTokenHash: 1 } });
  res.json({ active: Boolean(user?.calendarTokenHash) });
});

// A new subscription link, replacing any earlier one
calendarRouter.post('/feed', requireUser('Not signed in'), async (_req, res) => {
  const token = newRawToken();
  const { users } = await collections();
  await users.updateOne({ _id: currentUserId(res) }, { $set: { calendarTokenHash: hashToken(token) } });
  res.status(201).json({ url: feedUrl(token) });
});

// Turn the subscription link off
calendarRouter.delete('/feed', requireUser('Not signed in'), async (_req, res) => {
  const { users } = await collections();
  await users.updateOne({ _id: currentUserId(res) }, { $unset: { calendarTokenHash: '' } });
  res.json({ ok: true });
});
