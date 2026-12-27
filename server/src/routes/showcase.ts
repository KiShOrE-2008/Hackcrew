/*
 * A project's own public page at /p/<id>. The owner turns it on and picks which pictures from the project's cards
 * it shows; nothing else on the board, no notes and no other files are readable through it. Collaborators are
 * named only if they have a public profile of their own.
 */
import { Router, type Response } from 'express';
import { ObjectId } from 'mongodb';
import { z } from 'zod';
import { get } from '@vercel/blob';
import { collections } from '../db.js';
import { currentUserId } from '../auth-middleware.js';
import type { ProjectDoc } from '../models.js';
import { env } from '../env.js';
import { sendStream } from '../send-stream.js';
import type { ProjectLinks, PublicProject, ShowcaseSettings } from '../../../client/src/lib/types.js';

const NOT_FOUND = 'This project page is private or does not exist.';
const MAX_SCREENSHOTS = 8;
const PICTURE = /^image\/(png|jpeg|gif|webp|avif)$/;

/** A project whose page is on; archived projects and demo accounts have none */
export async function publicProject(id: string) {
  if (!ObjectId.isValid(id)) return null;
  const { projects } = await collections();
  return projects.findOne({ _id: new ObjectId(id), showcase: { $exists: true }, status: { $ne: 'archived' }, expiresAt: { $exists: false } });
}

/** The project's links, without a private repository's (or one that has not been read yet and may be private) */
function publicLinks(doc: ProjectDoc): ProjectLinks {
  const hideRepo = doc.github?.private || (doc.repoLinkedBy && !doc.github);
  return {
    repoUrl: hideRepo ? '' : (doc.links?.repoUrl ?? ''),
    demoUrl: doc.links?.demoUrl ?? '',
    videoUrl: doc.links?.videoUrl ?? '',
    deckUrl: doc.links?.deckUrl ?? '',
  };
}

/** Mounted on /api/showcase: open to everyone */
export const showcaseRouter = Router();

showcaseRouter.get('/:id', async (req, res) => {
  const doc = await publicProject(req.params.id);
  if (!doc) {
    res.status(404).json({ error: NOT_FOUND });
    return;
  }
  const { users, hackathons, files } = await collections();
  const people = await users
    .find({ _id: { $in: [doc.ownerId, ...doc.memberIds] } }, { projection: { name: 1, handle: 1, profilePublic: 1, hiddenHackathonIds: 1 } })
    .toArray();
  const owner = people.find((p) => p._id.equals(doc.ownerId));
  const named = people.filter((p) => p._id.equals(doc.ownerId) || (p.profilePublic && p.handle));
  // Named only when the owner was on its team and has not hidden it from their profile
  const h =
    doc.hackathonId && !(owner?.hiddenHackathonIds ?? []).some((x) => x.equals(doc.hackathonId!))
      ? await hackathons.findOne(
          { _id: doc.hackathonId, $or: [{ ownerId: doc.ownerId }, { memberIds: doc.ownerId }] },
          { projection: { title: 1, result: 1 } }
        )
      : null;
  const pictures = await files.find({ _id: { $in: doc.showcase!.screenshots }, parentId: doc._id }, { projection: { name: 1 } }).toArray();
  const byId = new Map(pictures.map((f) => [f._id.toHexString(), f.name]));
  const project: PublicProject = {
    id: doc._id.toHexString(),
    title: doc.title,
    tagline: doc.tagline,
    description: doc.description,
    status: doc.status,
    techStack: doc.techStack,
    links: publicLinks(doc),
    hackathon: h ? { title: h.title, outcome: h.result?.outcome ?? 'pending', placement: h.result?.placement ?? '' } : null,
    team: named
      .sort((a, b) => Number(b._id.equals(doc.ownerId)) - Number(a._id.equals(doc.ownerId)))
      .map((p) => ({ name: p.name, handle: p.profilePublic && p.handle ? p.handle : null })),
    others: people.length - named.length,
    screenshots: doc.showcase!.screenshots.flatMap((s) => {
      const name = byId.get(s.toHexString());
      return name ? [{ id: s.toHexString(), name }] : [];
    }),
  };
  res.set('Cache-Control', 'no-store').json({ project });
});

// A picture chosen for the page; any other file of the project is not found
showcaseRouter.get('/:id/images/:fileId', async (req, res) => {
  const doc = await publicProject(req.params.id);
  const chosen = doc?.showcase!.screenshots.find((s) => s.toHexString() === req.params.fileId);
  const { files } = await collections();
  const file = doc && chosen ? await files.findOne({ _id: chosen, parentId: doc._id }) : null;
  const blob =
    file && PICTURE.test(file.contentType) && env.blobToken
      ? await get(file.url, { access: 'private', token: env.blobToken }).catch(() => null)
      : null;
  if (!file || !blob?.stream) {
    res.status(404).json({ error: NOT_FOUND });
    return;
  }
  res.type(file.contentType).set('Cache-Control', 'public, max-age=300').set('X-Content-Type-Options', 'nosniff');
  await sendStream(blob.stream, res);
});

/** Mounted on /api/projects after its sign-in check: the owner's settings for the page */
export const showcaseSettingsRouter = Router();

async function owned(id: string, res: Response) {
  const { projects } = await collections();
  const doc = ObjectId.isValid(id) ? await projects.findOne({ _id: new ObjectId(id), ownerId: currentUserId(res) }) : null;
  if (!doc) res.status(404).json({ error: 'Only the owner of this project can change its public page.' });
  return doc;
}

async function settingsOf(doc: ProjectDoc): Promise<ShowcaseSettings> {
  const { files } = await collections();
  const pictures = await files
    .find({ parentId: doc._id, contentType: { $regex: PICTURE } }, { projection: { name: 1 } })
    .sort({ _id: -1 })
    .limit(60)
    .toArray();
  const picked = new Set((doc.showcase?.screenshots ?? []).map((s) => s.toHexString()));
  return {
    on: Boolean(doc.showcase),
    images: pictures.map((f) => ({ id: f._id.toHexString(), name: f.name, picked: picked.has(f._id.toHexString()) })),
  };
}

showcaseSettingsRouter.get('/:id/showcase', async (req, res) => {
  const doc = await owned(req.params.id, res);
  if (doc) res.json(await settingsOf(doc));
});

showcaseSettingsRouter.put('/:id/showcase', async (req, res) => {
  const parsed = z
    .object({
      on: z.boolean(),
      screenshots: z
        .array(z.string().regex(/^[a-f0-9]{24}$/))
        .max(MAX_SCREENSHOTS, `Pick up to ${MAX_SCREENSHOTS} pictures.`)
        .default([]),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0].message });
    return;
  }
  const doc = await owned(req.params.id, res);
  if (!doc) return;
  if (doc.expiresAt) {
    res.status(403).json({ error: 'Demo accounts cannot publish a project. Create an account to share yours.' });
    return;
  }
  const { projects, files } = await collections();
  const ids = parsed.data.screenshots.map((s) => new ObjectId(s));
  // Only pictures on this project's own cards
  const real = await files
    .find({ _id: { $in: ids }, parentId: doc._id, contentType: { $regex: PICTURE } }, { projection: { _id: 1 } })
    .toArray();
  const ok = new Set(real.map((f) => f._id.toHexString()));
  const updated = await projects.findOneAndUpdate(
    { _id: doc._id },
    parsed.data.on
      ? { $set: { showcase: { screenshots: ids.filter((i) => ok.has(i.toHexString())), publishedAt: doc.showcase?.publishedAt ?? new Date() } } }
      : { $unset: { showcase: '' } },
    { returnDocument: 'after' }
  );
  res.json(await settingsOf(updated!));
});
