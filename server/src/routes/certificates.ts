/*
 * Certificates from hackathons: each person adds their own, as a picture or PDF (kept private in Vercel Blob) or a
 * link to the organiser's page. The team sees them on the hackathon; the public profile shows the ones their owner
 * chose, unless the hackathon itself is hidden from it.
 */
import { Router, type Response } from 'express';
import { ObjectId } from 'mongodb';
import { z } from 'zod';
import { get, head } from '@vercel/blob';
import { handleUpload, type HandleUploadBody } from '@vercel/blob/client';
import { collections } from '../db.js';
import { currentUserId, requireUser, sessionUserId } from '../auth-middleware.js';
import { deleteBlobs } from '../cleanup.js';
import { accessFilter, link, type CertificateDoc } from '../models.js';
import { env } from '../env.js';
import { sendStream } from '../send-stream.js';
import type { CertificateView } from '../../../client/src/lib/types.js';

export const certificatesRouter = Router();
const signedIn = requireUser('Sign in to see certificates.');

const NOT_FOUND = 'Not found, or you are not on this team.';
const MAX_BYTES = 10 * 1024 * 1024;
const MAX_EACH = 5;
const TYPES = ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'];
const prefixOf = (hackathonId: string, userId: ObjectId) => `certificates/${hackathonId}/${userId.toHexString()}/`;

/** Where a certificate opens */
export const certificateHref = (c: CertificateDoc) => c.link ?? `/api/certificates/file/${c._id.toHexString()}`;

const toView = (c: CertificateDoc, viewer: ObjectId, name: string): CertificateView => ({
  id: c._id.toHexString(),
  name: c.name,
  personName: name,
  href: certificateHref(c),
  mine: c.userId.equals(viewer),
  onProfile: c.onProfile,
});

/** The hackathon and the signed-in person, if they are on its team */
async function onTeam(id: string, res: Response) {
  const { hackathons, users } = await collections();
  const me = currentUserId(res);
  const [doc, user] = await Promise.all([
    ObjectId.isValid(id) ? hackathons.findOne({ _id: new ObjectId(id), ...accessFilter(me) }) : null,
    users.findOne({ _id: me }),
  ]);
  if (!doc || !user) {
    res.status(404).json({ error: NOT_FOUND });
    return null;
  }
  return { doc, user };
}

certificatesRouter.get('/list/:hackathonId', signedIn, async (req, res) => {
  const found = await onTeam(String(req.params.hackathonId), res);
  if (!found) return;
  const { certificates, users } = await collections();
  // Someone who left the team keeps theirs, but it is no longer the team's
  const team = [found.doc.ownerId, ...found.doc.memberIds];
  const list = await certificates.find({ hackathonId: found.doc._id, userId: { $in: team } }).sort({ _id: 1 }).toArray();
  const people = await users.find({ _id: { $in: list.map((c) => c.userId) } }, { projection: { name: 1 } }).toArray();
  const nameOf = (id: ObjectId) => people.find((p) => p._id.equals(id))?.name ?? 'Former teammate';
  res.json({
    certificates: list.map((c) => toView(c, found.user._id, nameOf(c.userId))),
    uploads: Boolean(env.blobToken) && !found.user.isDemo,
  });
});

// Vercel Blob's client upload handshake: a short-lived token for one path of this person's
certificatesRouter.post('/upload', signedIn, async (req, res) => {
  const { users } = await collections();
  const user = await users.findOne({ _id: currentUserId(res) }, { projection: { isDemo: 1 } });
  if (!env.blobToken || user?.isDemo) {
    res.status(403).json({ error: user?.isDemo ? 'Demo accounts cannot upload files. Add a link instead.' : 'File uploads are not set up on this server.' });
    return;
  }
  try {
    const result = await handleUpload({
      token: env.blobToken,
      request: req,
      body: req.body as HandleUploadBody,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        const hackathonId = String((JSON.parse(clientPayload ?? '{}') as { hackathonId?: unknown }).hackathonId);
        const { hackathons } = await collections();
        const me = currentUserId(res);
        const mine = ObjectId.isValid(hackathonId) && (await hackathons.findOne({ _id: new ObjectId(hackathonId), ...accessFilter(me) }, { projection: { _id: 1 } }));
        if (!mine || !pathname.startsWith(prefixOf(hackathonId, me))) throw new Error(NOT_FOUND);
        return { allowedContentTypes: TYPES, maximumSizeInBytes: MAX_BYTES, addRandomSuffix: true };
      },
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Could not start the upload.' });
  }
});

const addSchema = z
  .object({
    name: z.string().trim().min(1, 'Give the certificate a name.').max(120),
    onProfile: z.boolean(),
    link: link.optional(),
    file: z.object({ url: z.string().url(), pathname: z.string().min(1).max(500) }).optional(),
  })
  .refine((c) => Boolean(c.link) !== Boolean(c.file), 'Add a file or a link.');

certificatesRouter.post('/:hackathonId', signedIn, async (req, res) => {
  const parsed = addSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0].message });
    return;
  }
  const hackathonId = String(req.params.hackathonId);
  const found = await onTeam(hackathonId, res);
  if (!found) return;
  const { doc, user } = found;
  const { certificates } = await collections();
  if ((await certificates.countDocuments({ hackathonId: doc._id, userId: user._id })) >= MAX_EACH) {
    res.status(400).json({ error: `You can keep up to ${MAX_EACH} certificates for one hackathon.` });
    return;
  }
  let file: CertificateDoc['file'];
  if (parsed.data.file) {
    // The file must really be in the store, at the path this person's token allowed
    const blob = env.blobToken && !user.isDemo ? await head(parsed.data.file.url, { token: env.blobToken }).catch(() => null) : null;
    if (!blob || !blob.pathname.startsWith(prefixOf(hackathonId, user._id)) || !TYPES.includes(blob.contentType)) {
      res.status(400).json({ error: 'The upload did not finish. Try again.' });
      return;
    }
    file = { url: blob.url, contentType: blob.contentType };
  }
  const certificate: CertificateDoc = {
    _id: new ObjectId(),
    hackathonId: doc._id,
    userId: user._id,
    name: parsed.data.name,
    ...(file ? { file } : { link: parsed.data.link }),
    onProfile: parsed.data.onProfile,
    createdAt: new Date(),
    ...(user.expiresAt ? { expiresAt: user.expiresAt } : {}),
  };
  await certificates.insertOne(certificate);
  res.status(201).json({ certificate: toView(certificate, user._id, user.name) });
});

const own = (id: string, res: Response) => ({ _id: new ObjectId(id), userId: currentUserId(res) });

certificatesRouter.patch('/:id', signedIn, async (req, res) => {
  const parsed = z.object({ onProfile: z.boolean() }).safeParse(req.body);
  const id = String(req.params.id);
  const { certificates } = await collections();
  const result = parsed.success && ObjectId.isValid(id) ? await certificates.updateOne(own(id, res), { $set: { onProfile: parsed.data.onProfile } }) : null;
  if (!result?.matchedCount) {
    res.status(404).json({ error: 'That certificate was already removed.' });
    return;
  }
  res.json({ ok: true });
});

certificatesRouter.delete('/:id', signedIn, async (req, res) => {
  const id = String(req.params.id);
  const { certificates } = await collections();
  const removed = ObjectId.isValid(id) ? await certificates.findOneAndDelete(own(id, res)) : null;
  if (!removed) {
    res.status(404).json({ error: 'That certificate was already removed.' });
    return;
  }
  if (removed.file) await deleteBlobs([removed.file.url]);
  res.json({ ok: true });
});

/** Its owner and the team can open a certificate; anyone can while its owner's public profile shows it */
async function mayOpen(c: CertificateDoc, viewer: ObjectId | null) {
  if (viewer?.equals(c.userId)) return true;
  const { hackathons, users } = await collections();
  const stillOnTeam = await hackathons.findOne({ _id: c.hackathonId, ...accessFilter(c.userId) }, { projection: { ownerId: 1, memberIds: 1 } });
  if (!stillOnTeam) return false;
  if (viewer && [stillOnTeam.ownerId, ...stillOnTeam.memberIds].some((id) => id.equals(viewer))) return true;
  if (!c.onProfile) return false;
  const owner = await users.findOne({ _id: c.userId, profilePublic: true, isDemo: { $ne: true } }, { projection: { hiddenHackathonIds: 1 } });
  return Boolean(owner && !(owner.hiddenHackathonIds ?? []).some((id) => id.equals(c.hackathonId)));
}

certificatesRouter.get('/file/:id', async (req, res) => {
  const { certificates } = await collections();
  const c = ObjectId.isValid(req.params.id) ? await certificates.findOne({ _id: new ObjectId(req.params.id) }) : null;
  const allowed = c?.file && env.blobToken && (await mayOpen(c, await sessionUserId(req)));
  const blob = allowed ? await get(c.file!.url, { access: 'private', token: env.blobToken }).catch(() => null) : null;
  if (!c?.file || !blob?.stream) {
    res.status(404).json({ error: 'This certificate is private or does not exist.' });
    return;
  }
  res
    .type(c.file.contentType)
    // Never kept by shared caches: it may be hidden again at any time
    .set('Cache-Control', 'private, max-age=60')
    .set('X-Content-Type-Options', 'nosniff')
    .set('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox")
    .set('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(c.name)}`);
  await sendStream(blob.stream, res);
});
