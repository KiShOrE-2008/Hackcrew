/*
 * Files on hackathon tasks and project cards (screenshots, the pitch PDF, design files), stored in Vercel Blob.
 *
 * Blobs are private. The browser uploads straight to Blob with a short-lived token from /upload, which is only
 * given for a task or card the person can open, under a path naming it. Then it records the file here, which
 * checks the blob is really there under that path. Files are read back only through /download, after the same
 * team check, so a file's address alone opens nothing.
 */
import { Router, type Response } from 'express';
import { ObjectId } from 'mongodb';
import { z } from 'zod';
import { del, get, head } from '@vercel/blob';
import { handleUpload, type HandleUploadBody } from '@vercel/blob/client';
import { collections } from '../db.js';
import { currentUserId, requireUser } from '../auth-middleware.js';
import { accessFilter, type FileDoc } from '../models.js';
import { env } from '../env.js';
import { sendStream } from '../send-stream.js';
import type { AttachmentView } from '../../../client/src/lib/types.js';

export const filesRouter = Router();
filesRouter.use(requireUser('Sign in to see files.'));

const NOT_FOUND = 'Not found, or you are not on this team.';
const MAX_BYTES = 10 * 1024 * 1024;
const MAX_PER_ITEM = 20;
const ALLOWED_TYPES = [
  'image/*',
  'application/pdf',
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/zip',
  'application/json',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
];
// Shown in the browser rather than downloaded: pictures and PDFs, nothing that could run a script
const INLINE = /^(image\/(png|jpeg|gif|webp|avif)|application\/pdf)$/;

const targetSchema = z.object({ kind: z.enum(['hackathon', 'project']), id: z.string().regex(/^[a-f0-9]{24}$/), itemId: z.string().min(1).max(100) });
type Target = z.infer<typeof targetSchema>;

const ready = () => Boolean(env.blobToken);
const prefixOf = (t: Target) => `cards/${t.kind}/${t.id}/${encodeURIComponent(t.itemId)}/`;

/** The hackathon or project and its task or card, if the signed-in person is on its team */
async function targetFor(t: Target, res: Response) {
  const { hackathons, projects } = await collections();
  const filter = { _id: new ObjectId(t.id), ...accessFilter(currentUserId(res)) };
  const doc = t.kind === 'hackathon' ? await hackathons.findOne(filter) : await projects.findOne(filter);
  if (!doc || !(doc.tasks as { id: string }[]).some((x) => x.id === t.itemId)) return null;
  return doc;
}

const toView = (f: FileDoc, viewer: ObjectId, ownerId: ObjectId): AttachmentView => ({
  id: f._id.toHexString(),
  name: f.name,
  size: f.size,
  contentType: f.contentType,
  uploaderName: f.uploaderName,
  createdAt: f.createdAt.toISOString(),
  canRemove: f.uploaderId.equals(viewer) || ownerId.equals(viewer),
});

async function notDemo(res: Response) {
  const { users } = await collections();
  const user = await users.findOne({ _id: currentUserId(res) }, { projection: { isDemo: 1, name: 1 } });
  if (user?.isDemo) {
    res.status(403).json({ error: 'Demo accounts cannot upload files. Create an account to attach files.' });
    return null;
  }
  return user;
}

// Whether uploads are set up on this server
filesRouter.get('/config', (_req, res) => {
  res.json({ enabled: ready(), maxBytes: MAX_BYTES });
});

// Vercel Blob's client upload handshake: a short-lived token for one path under the task or card
filesRouter.post('/upload', async (req, res) => {
  if (!ready()) {
    res.status(503).json({ error: 'File uploads are not set up on this server.' });
    return;
  }
  if (!(await notDemo(res))) return;
  try {
    const result = await handleUpload({
      token: env.blobToken,
      request: req,
      body: req.body as HandleUploadBody,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        const target = targetSchema.safeParse(JSON.parse(clientPayload ?? '{}'));
        if (!target.success || !pathname.startsWith(prefixOf(target.data)) || !(await targetFor(target.data, res))) {
          throw new Error(NOT_FOUND);
        }
        return { allowedContentTypes: ALLOWED_TYPES, maximumSizeInBytes: MAX_BYTES, addRandomSuffix: true };
      },
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Could not start the upload.' });
  }
});

const recordSchema = targetSchema.extend({
  url: z.string().url(),
  pathname: z.string().min(1).max(500),
  name: z.string().trim().min(1).max(200),
});

// Record an uploaded file on its task or card
filesRouter.post('/', async (req, res) => {
  const parsed = recordSchema.safeParse(req.body);
  if (!parsed.success || !ready()) {
    res.status(400).json({ error: 'Could not save the file.' });
    return;
  }
  const user = await notDemo(res);
  if (!user) return;
  const t = parsed.data;
  const doc = await targetFor(t, res);
  if (!doc || !t.pathname.startsWith(prefixOf(t))) {
    res.status(404).json({ error: NOT_FOUND });
    return;
  }
  const { files } = await collections();
  if ((await files.countDocuments({ parentId: doc._id, itemId: t.itemId })) >= MAX_PER_ITEM) {
    res.status(400).json({ error: `A task or card can have up to ${MAX_PER_ITEM} files.` });
    return;
  }
  // The blob must really be in the store, at the path this task's token allowed
  const blob = await head(t.url, { token: env.blobToken }).catch(() => null);
  if (!blob || blob.pathname !== t.pathname || blob.size > MAX_BYTES) {
    res.status(400).json({ error: 'The upload did not finish. Try again.' });
    return;
  }
  const file: FileDoc = {
    _id: new ObjectId(),
    kind: t.kind,
    parentId: doc._id,
    itemId: t.itemId,
    uploaderId: currentUserId(res),
    uploaderName: user.name,
    name: t.name,
    size: blob.size,
    contentType: blob.contentType,
    url: blob.url,
    pathname: blob.pathname,
    createdAt: new Date(),
  };
  await files.insertOne(file);
  res.status(201).json({ file: toView(file, currentUserId(res), doc.ownerId) });
});

// The files on one task or card, newest first
filesRouter.get('/list/:kind/:id/:itemId', async (req, res) => {
  const t = targetSchema.safeParse(req.params);
  const doc = t.success ? await targetFor(t.data, res) : null;
  if (!doc) {
    res.status(404).json({ error: NOT_FOUND });
    return;
  }
  const { files, users } = await collections();
  const me = await users.findOne({ _id: currentUserId(res) }, { projection: { isDemo: 1 } });
  const list = await files.find({ parentId: doc._id, itemId: t.data!.itemId }).sort({ _id: -1 }).toArray();
  res.json({ files: list.map((f) => toView(f, currentUserId(res), doc.ownerId)), enabled: ready() && !me?.isDemo });
});

/** A file, if the signed-in person is on the team it belongs to */
async function fileFor(id: string, res: Response) {
  if (!ObjectId.isValid(id)) return null;
  const { files } = await collections();
  const file = await files.findOne({ _id: new ObjectId(id) });
  const parent = file && (await targetFor({ kind: file.kind, id: file.parentId.toHexString(), itemId: file.itemId }, res));
  return file && parent ? { file, parent } : null;
}

// Open or download a file
filesRouter.get('/download/:fileId', async (req, res) => {
  const found = await fileFor(req.params.fileId, res);
  const blob = found && ready() ? await get(found.file.url, { access: 'private', token: env.blobToken }).catch(() => null) : null;
  if (!found || !blob || !blob.stream) {
    res.status(404).json({ error: NOT_FOUND });
    return;
  }
  const { file } = found;
  const inline = INLINE.test(file.contentType);
  res
    .status(200)
    .type(inline ? file.contentType : 'application/octet-stream')
    .set('Cache-Control', 'private, max-age=300')
    .set('X-Content-Type-Options', 'nosniff')
    .set('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox")
    .set('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.name)}`);
  await sendStream(blob.stream, res);
});

// Remove a file: the person who added it or the team lead
filesRouter.delete('/:fileId', async (req, res) => {
  const found = await fileFor(req.params.fileId, res);
  if (!found) {
    res.status(404).json({ error: NOT_FOUND });
    return;
  }
  const me = currentUserId(res);
  if (!found.file.uploaderId.equals(me) && !found.parent.ownerId.equals(me)) {
    res.status(403).json({ error: 'Only the person who added it or the team lead can remove a file.' });
    return;
  }
  const { files } = await collections();
  await files.deleteOne({ _id: found.file._id });
  if (ready()) await del(found.file.url, { token: env.blobToken }).catch(() => undefined);
  res.json({ ok: true });
});
