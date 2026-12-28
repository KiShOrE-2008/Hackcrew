/*
 * The team lead's join code for a hackathon: see it, make a new one, turn it off. Joining with it is in invites.ts.
 * Mounted on /api/hackathons after its sign-in check.
 */
import { Router, type Response } from 'express';
import { MongoServerError, ObjectId } from 'mongodb';
import { collections } from '../db.js';
import { currentUserId } from '../auth-middleware.js';
import { env } from '../env.js';
import { JOIN_CODE_DAYS, newJoinCode, showCode } from '../join-code.js';
import type { HackathonDoc } from '../models.js';
import type { JoinLink } from '../../../client/src/lib/types.js';

export const joinLinkRouter = Router();

const toView = (link: HackathonDoc['joinLink']): JoinLink | null =>
  link && link.expiresAt > new Date()
    ? { code: showCode(link.code), url: `${env.appUrl}/invite/${showCode(link.code)}`, expiresAt: link.expiresAt.toISOString() }
    : null;

async function owned(id: string, res: Response) {
  const { hackathons } = await collections();
  const doc = ObjectId.isValid(id) ? await hackathons.findOne({ _id: new ObjectId(id), ownerId: currentUserId(res) }) : null;
  if (!doc) res.status(404).json({ error: 'Only the team lead can share a join code.' });
  return doc;
}

joinLinkRouter.get('/:id/join-link', async (req, res) => {
  const doc = await owned(req.params.id, res);
  if (doc) res.set('Cache-Control', 'no-store').json({ link: toView(doc.joinLink) });
});

// A new code; an earlier one stops working
joinLinkRouter.post('/:id/join-link', async (req, res) => {
  const doc = await owned(req.params.id, res);
  if (!doc) return;
  if (doc.expiresAt) {
    res.status(403).json({ error: 'Demo accounts cannot invite people. Create an account to build a team.' });
    return;
  }
  const { hackathons } = await collections();
  for (let attempt = 0; ; attempt++) {
    const joinLink = { code: newJoinCode(), expiresAt: new Date(Date.now() + JOIN_CODE_DAYS * 24 * 60 * 60 * 1000) };
    try {
      await hackathons.updateOne({ _id: doc._id }, { $set: { joinLink } });
      res.status(201).json({ link: toView(joinLink) });
      return;
    } catch (err) {
      // Another team has this very code: draw again
      if (!(err instanceof MongoServerError && err.code === 11000) || attempt >= 3) throw err;
    }
  }
});

joinLinkRouter.delete('/:id/join-link', async (req, res) => {
  const doc = await owned(req.params.id, res);
  if (!doc) return;
  const { hackathons } = await collections();
  await hackathons.updateOne({ _id: doc._id }, { $unset: { joinLink: '' } });
  res.json({ ok: true });
});
