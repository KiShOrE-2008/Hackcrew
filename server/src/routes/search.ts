/*
 * One search over everything the person can open: their hackathons, tasks and cards, projects, and people (friends
 * by name, anyone by the start of their username, as on the Friends page).
 */
import { Router } from 'express';
import { collections } from '../db.js';
import { currentUserId, requireUser } from '../auth-middleware.js';
import { accessFilter } from '../models.js';
import { friendsOf } from './friends.js';
import type { SearchHit, SearchResults } from '../../../client/src/lib/types.js';

export const searchRouter = Router();
searchRouter.use(requireUser('Sign in to search.'));

const PER_GROUP = 6;

searchRouter.get('/', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 60) : '';
  const results: SearchResults = { hackathons: [], tasks: [], projects: [], people: [] };
  if (q.length < 2) {
    res.json(results);
    return;
  }
  const me = currentUserId(res);
  const needle = q.toLowerCase();
  const pattern = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const has = (...texts: (string | undefined)[]) => texts.some((t) => t?.toLowerCase().includes(needle));
  const { hackathons, projects, users } = await collections();
  const handle = needle.replace(/^@/, '').replace(/[^a-z0-9-]/g, '');

  const [hackathonDocs, projectDocs, friends, byHandle] = await Promise.all([
    hackathons
      .find(
        { $and: [accessFilter(me), { $or: ['title', 'teamName', 'domain', 'psId', 'problemStatement', 'tasks.title'].map((f) => ({ [f]: pattern })) }] },
        { projection: { title: 1, teamName: 1, domain: 1, psId: 1, problemStatement: 1, tasks: 1 } }
      )
      .sort({ updatedAt: -1 })
      .limit(100)
      .toArray(),
    projects
      .find(
        { $and: [accessFilter(me), { $or: ['title', 'tagline', 'description', 'techStack', 'tasks.title'].map((f) => ({ [f]: pattern })) }] },
        { projection: { title: 1, tagline: 1, description: 1, techStack: 1, tasks: 1 } }
      )
      .sort({ updatedAt: -1 })
      .limit(100)
      .toArray(),
    friendsOf(me),
    handle.length < 2
      ? []
      : users
          .find({ handle: { $regex: `^${handle}` }, _id: { $ne: me }, isDemo: { $ne: true } }, { projection: { name: 1, handle: 1, profilePublic: 1 } })
          .limit(PER_GROUP)
          .toArray(),
  ]);

  // Names that match come before matches further down the page
  const titleFirst = (a: { title: string }, b: { title: string }) => Number(has(b.title)) - Number(has(a.title));
  const tasks: (SearchHit & { done: boolean })[] = [];
  for (const d of hackathonDocs.sort(titleFirst)) {
    const url = `/dashboard/hackathons/${d._id.toHexString()}`;
    if (has(d.title, d.teamName, d.domain, d.psId, d.problemStatement)) {
      results.hackathons.push({ id: d._id.toHexString(), title: d.title, detail: `Team ${d.teamName}`, url });
    }
    for (const t of d.tasks ?? []) {
      if (has(t.title)) tasks.push({ id: `${d._id.toHexString()}-${t.id}`, title: t.title, detail: d.title, url: `${url}?comments=${encodeURIComponent(t.id)}`, done: t.completed });
    }
  }
  for (const d of projectDocs.sort(titleFirst)) {
    const url = `/projects/${d._id.toHexString()}`;
    if (has(d.title, d.tagline, d.description, ...d.techStack)) {
      results.projects.push({ id: d._id.toHexString(), title: d.title, detail: d.tagline || d.techStack.slice(0, 3).join(', '), url });
    }
    for (const t of d.tasks ?? []) {
      if (has(t.title)) tasks.push({ id: `${d._id.toHexString()}-${t.id}`, title: t.title, detail: d.title, url: `${url}?comments=${encodeURIComponent(t.id)}`, done: t.column === 'done' });
    }
  }
  // Open work first
  results.tasks = tasks
    .sort((a, b) => Number(a.done) - Number(b.done))
    .slice(0, PER_GROUP)
    .map(({ done, ...t }) => ({ ...t, detail: done ? `${t.detail}, done` : t.detail }));

  const people = new Map<string, SearchHit>();
  const add = (id: string, name: string, username: string, isPublic: boolean, friend: boolean) =>
    people.has(id) ||
    people.set(id, { id, title: name, detail: `@${username}${friend ? ', friend' : ''}`, url: isPublic ? `/u/${username}` : '/friends' });
  for (const f of friends) if (has(f.name) || (handle && f.username.includes(handle))) add(f.userId, f.name, f.username, f.profilePublic, true);
  for (const u of byHandle) add(u._id.toHexString(), u.name, u.handle!, Boolean(u.profilePublic), false);

  results.hackathons = results.hackathons.slice(0, PER_GROUP);
  results.projects = results.projects.slice(0, PER_GROUP);
  results.people = [...people.values()].slice(0, PER_GROUP);
  res.json(results);
});
