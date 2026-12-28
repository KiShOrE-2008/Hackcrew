/*
 * A project's own public page at /p/<id>. The owner turns it on and picks which pictures from the project's cards
 * it shows; nothing else on the board, no notes and no other files are readable through it. Collaborators are
 * named only if they have a public profile of their own.
 */
import { Router, type Response } from 'express';
import { createHash } from 'node:crypto';
import { Binary, ObjectId } from 'mongodb';
import { z } from 'zod';
import { get } from '@vercel/blob';
import { collections } from '../db.js';
import { currentUserId } from '../auth-middleware.js';
import type { HackathonDoc, ProjectDoc } from '../models.js';
import { env } from '../env.js';
import { sendStream } from '../send-stream.js';
import type { ProjectLinks, PublicProject, ShowcaseSettings } from '../../../client/src/lib/types.js';

const NOT_FOUND = 'This project page is private or does not exist.';
const MAX_SCREENSHOTS = 8;
// WhatsApp leaves out pictures much larger than this
const MAX_CARD_BYTES = 300 * 1024;
// Raise it when the drawing changes (client/src/lib/previewCard.ts), so saved pictures are drawn again
const CARD_DESIGN = 1;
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

/** The hackathon the page names: only when the owner was on its team and has not hidden it from their profile */
export async function publicHackathonOf(doc: ProjectDoc) {
  if (!doc.hackathonId) return null;
  const { users, hackathons } = await collections();
  const owner = await users.findOne({ _id: doc.ownerId }, { projection: { hiddenHackathonIds: 1 } });
  if ((owner?.hiddenHackathonIds ?? []).some((x) => x.equals(doc.hackathonId!))) return null;
  return hackathons.findOne(
    { _id: doc.hackathonId, $or: [{ ownerId: doc.ownerId }, { memberIds: doc.ownerId }] },
    { projection: { title: 1, result: 1 } }
  );
}

const AWARD: Record<string, string> = { winner: 'Winner', finalist: 'Finalist', shortlisted: 'Shortlisted' };

/** "Winner at SmartHacks", "2nd place at SmartHacks", or empty without a result to show off */
export function awardOf(h: Pick<HackathonDoc, 'title' | 'result'> | null) {
  const label = h && AWARD[h.result?.outcome ?? ''];
  return label ? `${h.result.placement || label} at ${h.title}` : '';
}

/** What the picture in link previews shows, and a signature of it to notice when a saved one is out of date */
async function cardOf(doc: ProjectDoc) {
  const facts = {
    title: doc.title,
    tagline: doc.tagline || doc.description.slice(0, 160),
    award: awardOf(await publicHackathonOf(doc)),
    imageId: doc.showcase?.screenshots[0]?.toHexString() ?? null,
  };
  const signature = createHash('sha256').update(JSON.stringify([CARD_DESIGN, facts])).digest('hex').slice(0, 24);
  return { ...facts, signature };
}

/** The saved picture, unless something on it has changed or been hidden since it was drawn */
export async function currentCard(doc: ProjectDoc) {
  const { previewCards } = await collections();
  return previewCards.findOne({ _id: doc._id, signature: (await cardOf(doc)).signature });
}

/** Mounted on /api/showcase: open to everyone */
export const showcaseRouter = Router();

showcaseRouter.get('/:id', async (req, res) => {
  const doc = await publicProject(req.params.id);
  if (!doc) {
    res.status(404).json({ error: NOT_FOUND });
    return;
  }
  const { users, files } = await collections();
  const people = await users
    .find({ _id: { $in: [doc.ownerId, ...doc.memberIds] } }, { projection: { name: 1, handle: 1, profilePublic: 1 } })
    .toArray();
  const named = people.filter((p) => p._id.equals(doc.ownerId) || (p.profilePublic && p.handle));
  const h = await publicHackathonOf(doc);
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

// The picture chat apps show next to a link to the page
showcaseRouter.get('/:id/card.jpg', async (req, res) => {
  const doc = await publicProject(req.params.id);
  const card = doc && (await currentCard(doc));
  if (!card) {
    res.status(404).json({ error: NOT_FOUND });
    return;
  }
  res.type('image/jpeg').set('Cache-Control', 'public, max-age=300').set('X-Content-Type-Options', 'nosniff').send(Buffer.from(card.image.buffer));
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
  const { files, previewCards } = await collections();
  const pictures = await files
    .find({ parentId: doc._id, contentType: { $regex: PICTURE } }, { projection: { name: 1 } })
    .sort({ _id: -1 })
    .limit(60)
    .toArray();
  const card = await cardOf(doc);
  const saved = doc.showcase && (await previewCards.findOne({ _id: doc._id }, { projection: { signature: 1 } }));
  const picked = new Set((doc.showcase?.screenshots ?? []).map((s) => s.toHexString()));
  return {
    on: Boolean(doc.showcase),
    images: pictures.map((f) => ({ id: f._id.toHexString(), name: f.name, picked: picked.has(f._id.toHexString()) })),
    card: { ...card, stale: Boolean(doc.showcase) && saved?.signature !== card.signature },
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
  const { projects, files, previewCards } = await collections();
  if (!parsed.data.on) await previewCards.deleteOne({ _id: doc._id });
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

// The picture for link previews, drawn by the owner's browser from what settingsOf() says it shows
showcaseSettingsRouter.put('/:id/showcase/card', async (req, res) => {
  const parsed = z.object({ signature: z.string().max(64), jpeg: z.string().max(Math.ceil(MAX_CARD_BYTES / 3) * 4) }).safeParse(req.body);
  const image = parsed.success ? Buffer.from(parsed.data.jpeg, 'base64') : null;
  // A JPEG starts with these bytes; nothing else is ever sent back as a picture
  if (!parsed.success || !image || image.length < 100 || image[0] !== 0xff || image[1] !== 0xd8 || image[2] !== 0xff) {
    res.status(400).json({ error: 'The preview picture could not be saved.' });
    return;
  }
  const doc = await owned(req.params.id, res);
  if (!doc) return;
  if (!doc.showcase || doc.expiresAt) {
    res.status(400).json({ error: 'Publish the page first.' });
    return;
  }
  const { previewCards } = await collections();
  await previewCards.updateOne(
    { _id: doc._id },
    { $set: { image: new Binary(image), signature: parsed.data.signature, updatedAt: new Date() } },
    { upsert: true }
  );
  res.json(await settingsOf(doc));
});
