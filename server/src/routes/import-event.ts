/* Fills in a new hackathon from an Unstop link. Nothing is saved here: the form shows it for the person to check */
import { Router } from 'express';
import { z } from 'zod';
import { currentUserId, requireUser } from '../auth-middleware.js';
import { hit, tooMany, type Limit } from '../rate-limit.js';
import { fetchUnstop, unstopId } from '../unstop.js';

const IMPORTS: Limit = { name: 'event-import', max: 20, windowMs: 10 * 60 * 1000 };
const bodySchema = z.object({ link: z.string().trim().max(2000) });

export const importEventRouter = Router();
importEventRouter.use(requireUser('Sign in to add a hackathon from a link.'));

importEventRouter.post('/', async (req, res) => {
  const parsed = bodySchema.safeParse(req.body);
  const id = parsed.success ? unstopId(parsed.data.link) : null;
  if (!parsed.success || !id) {
    res.status(400).json({ error: "This is not a link to one Unstop event. Open the event on Unstop and copy its page's link." });
    return;
  }
  const { allowed, retryAfter } = await hit(IMPORTS, currentUserId(res).toHexString());
  if (!allowed) {
    tooMany(res, retryAfter, 'You have looked up many links in a row');
    return;
  }
  try {
    const event = await fetchUnstop(id, parsed.data.link);
    if (event) res.json({ event });
    else res.status(404).json({ error: 'Unstop has no event at this link. It may have been removed.' });
  } catch (err) {
    console.error('Unstop import failed:', err instanceof z.ZodError ? 'the answer has a different shape' : err instanceof Error ? err.message : err);
    res.status(502).json({ error: 'Unstop did not give the details. Try again in a moment, or type them in below.' });
  }
});
