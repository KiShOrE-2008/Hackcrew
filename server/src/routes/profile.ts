import { Router } from 'express';
import { ObjectId } from 'mongodb';
import { z } from 'zod';
import { collections } from '../db.js';
import { currentUserId, requireUser } from '../auth-middleware.js';
import { accessFilter, toHackathonView, type HackathonDoc, type ProjectDoc, type UserDoc } from '../models.js';
import { certificateHref } from './certificates.js';
import { projectProgress } from './projects.js';
import { usernameSchema } from '../usernames.js';
import { normalizeLink, PLATFORMS } from '../social-links.js';
import { githubIdsOf } from '../activity.js';
import { env } from '../env.js';
import { heatmapSvg, safeTimeZone } from '../heatmap-svg.js';
import type {
  ProfileActivity,
  ProfileHackathon,
  ProfileProject,
  ProfileSettings,
  PublicProfile,
  TeammateCandidate,
} from '../../../client/src/lib/types.js';

export const profileRouter = Router();

const NOT_FOUND = 'This profile is private or does not exist.';

const settingsSchema = z.object({
  isPublic: z.boolean().optional(),
  handle: usernameSchema.optional(),
  bio: z.string().trim().max(160, 'Keep the bio under 160 characters').optional(),
  hiddenHackathonIds: z.array(z.string().regex(/^[a-f0-9]{24}$/)).max(500).optional(),
  // Projects to show on the public profile; every other project stays off it
  shownProjectIds: z.array(z.string().regex(/^[a-f0-9]{24}$/)).max(500).optional(),
  // Platform id -> full link or username; an empty string removes that link
  links: z.record(z.string(), z.string().max(300)).optional(),
  lookingForTeam: z.boolean().optional(),
  skills: z
    .array(z.string().trim().min(1).max(30))
    .max(12, 'Pick up to 12 skills')
    .transform((list) => [...new Map(list.map((s) => [s.toLowerCase(), s])).values()])
    .optional(),
});

/** Only known platforms, in their fixed order */
const orderedLinks = (links: Record<string, string> | undefined) =>
  Object.fromEntries(Object.keys(PLATFORMS).flatMap((p) => (links?.[p] ? [[p, links[p]]] : [])));

/**
 * The profile view of a hackathon, from the point of view of one person on its team.
 * Only what a portfolio needs: no problem statement, tasks, links other than the project page, or teammates.
 */
function toProfileHackathon(doc: HackathonDoc, userId: ObjectId, hidden: Set<string>): ProfileHackathon {
  const h = toHackathonView(doc, userId);
  const isOwner = doc.ownerId.equals(userId);
  const me = h.operatives.find((o) => o.userId === userId.toHexString());
  return {
    id: h.id,
    title: h.title,
    teamName: h.teamName,
    domain: h.domain,
    status: h.status,
    kickoffDate: h.kickoffDate,
    submissionDeadline: h.submissionDeadline,
    finalPresentationDate: h.finalPresentationDate,
    role: me?.role || (isOwner ? 'Team lead' : 'Member'),
    position: isOwner ? 'Team lead' : 'Member',
    result: { outcome: h.result.outcome, placement: h.result.placement, prize: h.result.prize },
    projectUrl: h.submission.projectUrl,
    // Hackathons submitted before the date was recorded count as submitted on their deadline
    submittedAt:
      h.status === 'submitted' || h.status === 'completed'
        ? (doc.submittedAt?.toISOString() ?? h.submissionDeadline ?? null)
        : null,
    hidden: hidden.has(h.id),
  };
}

/** Everything a profile is built from, read once */
export async function loadProfile(user: UserDoc, certificatesShown: 'all' | 'public' = 'all') {
  const { hackathons, projects, certificates } = await collections();
  const mine = await certificates
    .find({ userId: user._id, ...(certificatesShown === 'public' ? { onProfile: true } : {}) })
    .sort({ _id: 1 })
    .toArray();
  const hackathonDocs = await hackathons.find(accessFilter(user._id)).sort({ kickoffDate: -1 }).toArray();
  const projectDocs = await projects.find(accessFilter(user._id)).sort({ updatedAt: -1 }).toArray();
  const hidden = new Set((user.hiddenHackathonIds ?? []).map((id) => id.toHexString()));
  const list = hackathonDocs.map((d) => ({
    ...toProfileHackathon(d, user._id, hidden),
    certificates: mine
      .filter((c) => c.hackathonId.equals(d._id))
      .map((c) => ({ id: c._id.toHexString(), name: c.name, href: certificateHref(c) })),
  }));
  return { hackathonDocs, projectDocs, list, projectList: profileProjects(user, projectDocs, list) };
}

// The heatmap looks back at most this far (the year picker offers the years in between)
const ACTIVITY_YEARS = 5;
const MAX_ACTIVITY = 5000;

/**
 * The person's own dated work: hackathon tasks they ticked off, their updates to projects and their commits to the
 * projects' repositories. Only times, kinds and which hackathon or project leave the server. A public profile counts
 * only the hackathons and projects it shows
 */
export function profileActivity(
  user: UserDoc,
  hackathonDocs: HackathonDoc[],
  projectDocs: ProjectDoc[],
  only?: { hackathonIds: Set<string>; projectIds: Set<string> }
): ProfileActivity[] {
  const me = user._id.toHexString();
  const mine = githubIdsOf(user);
  const since = new Date();
  since.setFullYear(since.getFullYear() - ACTIVITY_YEARS);
  const events: ProfileActivity[] = [];
  for (const doc of hackathonDocs) {
    const hackathonId = doc._id.toHexString();
    if (only && !only.hackathonIds.has(hackathonId)) continue;
    for (const t of doc.tasks ?? []) {
      if (t.completed && t.completedBy === me && t.completedAt) events.push({ at: t.completedAt, kind: 'task', hackathonId });
    }
  }
  for (const doc of projectDocs) {
    const projectId = doc._id.toHexString();
    if (only && !only.projectIds.has(projectId)) continue;
    for (const a of doc.activity ?? []) {
      if (a.actorId === me) events.push({ at: a.at, kind: 'update', projectId });
    }
    for (const c of doc.github?.commitLog ?? []) {
      if (mine.has(c.githubId)) events.push({ at: c.at, kind: 'commit', projectId });
    }
  }
  return events
    .filter((e) => new Date(e.at) >= since)
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, MAX_ACTIVITY);
}

/**
 * Projects the user owns or collaborates on, as a portfolio shows them: no board, notes or collaborators.
 * The linked hackathon is named only if the user is on its team and has not hidden it from the profile.
 */
function profileProjects(user: UserDoc, docs: ProjectDoc[], hackathonList: ProfileHackathon[]): ProfileProject[] {
  const shown = new Set((user.profileProjectIds ?? []).map((id) => id.toHexString()));
  const hackathonTitles = new Map(hackathonList.filter((h) => !h.hidden).map((h) => [h.id, h.title]));
  return docs.map((d) => ({
    id: d._id.toHexString(),
    title: d.title,
    tagline: d.tagline,
    status: d.status,
    techStack: d.techStack,
    // Not a private repository's name, nor one that has not been read yet and may be private
    repoUrl: d.github?.private || (d.repoLinkedBy && !d.github) ? '' : (d.links?.repoUrl ?? ''),
    demoUrl: d.links?.demoUrl ?? '',
    hackathonTitle: d.hackathonId ? (hackathonTitles.get(d.hackathonId.toHexString()) ?? null) : null,
    position: d.ownerId.equals(user._id) ? 'Owner' : 'Collaborator',
    progress: projectProgress(d.tasks),
    hasPage: Boolean(d.showcase && d.status !== 'archived'),
    shown: shown.has(d._id.toHexString()),
  }));
}

async function settingsFor(user: UserDoc): Promise<ProfileSettings> {
  const { hackathonDocs, projectDocs, list, projectList } = await loadProfile(user);
  return {
    name: user.name,
    handle: user.handle ?? '',
    bio: user.bio ?? '',
    memberSince: user.createdAt.toISOString(),
    links: orderedLinks(user.links),
    isPublic: Boolean(user.profilePublic && user.handle),
    canBePublic: !user.isDemo,
    hackathons: list,
    projects: projectList,
    // Your own heatmap counts everything, hidden hackathons included, as the list above does
    activity: profileActivity(user, hackathonDocs, projectDocs),
    lookingForTeam: Boolean(user.lookingForTeam),
    skills: user.skills ?? [],
  };
}

// Your own profile settings and every hackathon you are on, including hidden ones
profileRouter.get('/me', requireUser('Not signed in'), async (_req, res) => {
  const { users } = await collections();
  const user = await users.findOne({ _id: currentUserId(res) });
  if (!user) {
    res.status(401).json({ error: 'Not signed in' });
    return;
  }
  res.json({ profile: await settingsFor(user) });
});

profileRouter.patch('/me', requireUser('Not signed in'), async (req, res) => {
  const parsed = settingsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0].message });
    return;
  }
  const { users } = await collections();
  const user = await users.findOne({ _id: currentUserId(res) });
  if (!user) {
    res.status(401).json({ error: 'Not signed in' });
    return;
  }
  const { isPublic, handle, bio, hiddenHackathonIds, shownProjectIds, lookingForTeam, skills } = parsed.data;

  let links: Record<string, string> | undefined;
  if (parsed.data.links) {
    links = { ...(user.links ?? {}) };
    for (const [platform, raw] of Object.entries(parsed.data.links)) {
      const result = normalizeLink(platform, raw);
      if ('error' in result) {
        res.status(400).json({ error: result.error, field: platform });
        return;
      }
      if (result.url) links[platform] = result.url;
      else delete links[platform];
    }
  }
  if (user.isDemo && (isPublic || handle)) {
    res.status(403).json({ error: 'Demo accounts cannot have a public profile. Create an account to share yours.' });
    return;
  }
  if (isPublic && !handle && !user.handle) {
    res.status(400).json({ error: 'Choose a username first.' });
    return;
  }
  if (handle && handle !== user.handle && (await users.findOne({ handle }, { projection: { _id: 1 } }))) {
    res.status(409).json({ error: `The username ${handle} is taken. Try another.` });
    return;
  }

  try {
    const updated = await users.findOneAndUpdate(
      { _id: user._id },
      {
        $set: {
          ...(isPublic !== undefined ? { profilePublic: isPublic } : {}),
          ...(handle ? { handle } : {}),
          ...(bio !== undefined ? { bio } : {}),
          ...(hiddenHackathonIds ? { hiddenHackathonIds: hiddenHackathonIds.map((id) => new ObjectId(id)) } : {}),
          ...(shownProjectIds ? { profileProjectIds: shownProjectIds.map((id) => new ObjectId(id)) } : {}),
          ...(links ? { links } : {}),
          ...(lookingForTeam !== undefined ? { lookingForTeam } : {}),
          ...(skills ? { skills } : {}),
        },
      },
      { returnDocument: 'after' }
    );
    res.json({ profile: await settingsFor(updated!) });
  } catch (err) {
    // Two people claiming the same name at the same moment: the unique index decides
    if ((err as { code?: number }).code === 11000) {
      res.status(409).json({ error: `The username ${handle} is taken. Try another.` });
      return;
    }
    throw err;
  }
});

/** A public profile's user by handle, or null for private, demo and unknown profiles (which all look the same) */
async function publicUser(raw: string) {
  const handle = usernameSchema.safeParse(raw);
  const { users } = await collections();
  const user = handle.success ? await users.findOne({ handle: handle.data }) : null;
  return user && user.profilePublic && !user.isDemo ? user : null;
}

/** What a public profile shows: hackathons not hidden, projects chosen and not archived, and their activity */
export async function publicParts(user: UserDoc) {
  const { hackathonDocs, projectDocs, list, projectList } = await loadProfile(user, 'public');
  const visible = list.filter((h) => !h.hidden).map(({ hidden: _hidden, ...rest }) => rest);
  const shown = projectList.filter((p) => p.shown && p.status !== 'archived');
  const shownProjects = shown.map(({ shown: _shown, ...rest }) => rest);
  const activity = profileActivity(user, hackathonDocs, projectDocs, {
    hackathonIds: new Set(visible.map((h) => h.id)),
    projectIds: new Set(shown.map((p) => p.id)),
  });
  return { visible, shownProjects, activity };
}

// Everything the account holds, as one JSON file to keep or move elsewhere
profileRouter.get('/me/export', requireUser('Not signed in'), async (_req, res) => {
  const { users } = await collections();
  const user = await users.findOne({ _id: currentUserId(res) });
  if (!user) {
    res.status(401).json({ error: 'Not signed in' });
    return;
  }
  const { hackathonDocs, projectDocs, list } = await loadProfile(user);
  const data = {
    exportedAt: new Date().toISOString(),
    account: {
      name: user.name,
      email: user.email,
      username: user.handle ?? null,
      bio: user.bio ?? '',
      links: orderedLinks(user.links),
      skills: user.skills ?? [],
      lookingForTeam: Boolean(user.lookingForTeam),
      publicProfile: Boolean(user.profilePublic),
      memberSince: user.createdAt.toISOString(),
    },
    hackathons: hackathonDocs.map((d) => toHackathonView(d, user._id)),
    certificates: list.flatMap((h) =>
      h.certificates.map((c) => ({ hackathonId: h.id, name: c.name, url: new URL(c.href, env.appUrl).href }))
    ),
    // Only what the project page shows: no access lists, and no other people's commit history
    projects: projectDocs.map((d) => ({
      id: d._id.toHexString(),
      title: d.title,
      tagline: d.tagline,
      description: d.description,
      status: d.status,
      techStack: d.techStack,
      links: d.links,
      startDate: d.startDate,
      targetDate: d.targetDate,
      tasks: d.tasks,
      milestones: d.milestones,
      activity: d.activity,
      createdAt: d.createdAt.toISOString(),
      updatedAt: d.updatedAt.toISOString(),
    })),
    activity: profileActivity(user, hackathonDocs, projectDocs),
  };
  res
    .set('Cache-Control', 'no-store')
    .attachment(`hackcrew-${user.handle ?? 'export'}-${data.exportedAt.slice(0, 10)}.json`)
    .type('application/json')
    .send(JSON.stringify(data, null, 2));
});

const MAX_CANDIDATES = 30;

// Public profiles that are looking for a team, newest first; ?q= matches a name, username or skill
profileRouter.get('/teammates/search', requireUser('Not signed in'), async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 40) : '';
  const pattern = q && new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const { users, hackathons } = await collections();
  const found = await users
    .find(
      {
        profilePublic: true,
        isDemo: { $ne: true },
        lookingForTeam: true,
        handle: { $exists: true },
        _id: { $ne: currentUserId(res) },
        ...(pattern ? { $or: [{ name: pattern }, { handle: pattern }, { skills: pattern }] } : {}),
      },
      { projection: { name: 1, handle: 1, bio: 1, skills: 1, hiddenHackathonIds: 1 } }
    )
    .sort({ _id: -1 })
    .limit(MAX_CANDIDATES)
    .toArray();
  const people: TeammateCandidate[] = await Promise.all(
    found.map(async (u) => {
      // Counted as the public profile shows them: hidden hackathons are left out
      const docs = await hackathons
        .find({ ...accessFilter(u._id), _id: { $nin: u.hiddenHackathonIds ?? [] } }, { projection: { 'result.outcome': 1 } })
        .toArray();
      return {
        name: u.name,
        handle: u.handle!,
        bio: u.bio ?? '',
        skills: u.skills ?? [],
        hackathons: docs.length,
        wins: docs.filter((d) => d.result?.outcome === 'winner').length,
      };
    })
  );
  res.json({ people });
});

// The heatmap of a public profile as a picture, for READMEs and portfolios; cached for an hour
profileRouter.get('/:handle/heatmap.svg', async (req, res) => {
  const user = await publicUser(req.params.handle);
  if (!user) {
    res.status(404).json({ error: NOT_FOUND });
    return;
  }
  const { visible, activity } = await publicParts(user);
  res
    .type('image/svg+xml')
    .set('Cache-Control', 'public, max-age=3600')
    .set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'")
    .send(heatmapSvg({ name: user.name, handle: user.handle!, hackathons: visible, activity, timeZone: safeTimeZone(user.timeZone) }));
});

// Anyone can read a public profile; private, demo and unknown profiles all look the same (404)
profileRouter.get('/:handle', async (req, res) => {
  const user = await publicUser(req.params.handle);
  if (!user) {
    res.status(404).json({ error: NOT_FOUND });
    return;
  }
  const { visible, shownProjects, activity } = await publicParts(user);
  const profile: PublicProfile = {
    name: user.name,
    handle: user.handle!,
    bio: user.bio ?? '',
    memberSince: user.createdAt.toISOString(),
    links: orderedLinks(user.links),
    hackathons: visible,
    projects: shownProjects,
    activity,
    lookingForTeam: Boolean(user.lookingForTeam),
    skills: user.skills ?? [],
  };
  res.set('Cache-Control', 'no-store').json({ profile });
});
