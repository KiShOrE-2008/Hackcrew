/* The final check before submitting: does every link open for someone without an account? Mounted on /api/hackathons */
import { Router } from 'express';
import { ObjectId } from 'mongodb';
import { collections } from '../db.js';
import { currentUserId } from '../auth-middleware.js';
import { accessFilter, DEFAULT_SUBMISSION } from '../models.js';
import { checkLink } from '../link-check.js';
import { hit, tooMany, type Limit } from '../rate-limit.js';
import type { LinkCheck, SubmissionLinks } from '../../../client/src/lib/types.js';

export const submissionCheckRouter = Router();

const CHECKS: Limit = { name: 'submission-check', max: 20, windowMs: 10 * 60 * 1000 };

submissionCheckRouter.post('/:id/check-links', async (req, res) => {
  const { hackathons } = await collections();
  const me = currentUserId(res);
  const doc = ObjectId.isValid(req.params.id) ? await hackathons.findOne({ _id: new ObjectId(req.params.id), ...accessFilter(me) }) : null;
  if (!doc) {
    res.status(404).json({ error: 'Hackathon not found.' });
    return;
  }
  const { allowed, retryAfter } = await hit(CHECKS, me.toHexString());
  if (!allowed) {
    tooMany(res, retryAfter, 'You have checked many times in a row');
    return;
  }
  const links = { ...DEFAULT_SUBMISSION, ...doc.submission };
  const checks: LinkCheck[] = await Promise.all(
    (Object.keys(DEFAULT_SUBMISSION) as (keyof SubmissionLinks)[]).map(async (key) => ({
      key,
      ...(links[key] ? await checkLink(links[key]) : { state: 'missing' as const, message: 'Not added yet.' }),
    }))
  );
  res.json({ checks });
});
