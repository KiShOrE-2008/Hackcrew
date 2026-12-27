import { ObjectId } from 'mongodb';
import { collections } from './db.js';
import { accessFilter, type HackathonDoc, type UserDoc } from './models.js';
import type { TeamActivity } from '../../client/src/lib/types.js';

/**
 * The GitHub accounts that are this person's, to match commits to them: the one they sign in with and the one
 * they share repositories from (usually the same)
 */
export function githubIdsOf(user: Pick<UserDoc, 'githubId' | 'githubRepos'>) {
  const ids = new Set<number>();
  if (user.githubId && /^\d+$/.test(user.githubId)) ids.add(Number(user.githubId));
  if (user.githubRepos?.githubId) ids.add(user.githubRepos.githubId);
  return ids;
}

/**
 * Each teammate's dated work on a hackathon: tasks they ticked off there, and their updates and commits on the
 * projects linked to it that the viewer can open. Only times and kinds, by operative, newest first
 */
export async function teamActivityOf(doc: HackathonDoc, viewer: ObjectId): Promise<TeamActivity[]> {
  const { projects, users } = await collections();
  const operativeOf = new Map(doc.operatives.flatMap((o) => (o.userId && !o.invitePending ? [[o.userId, o.id] as const] : [])));
  const events: TeamActivity[] = [];
  for (const t of doc.tasks ?? []) {
    const operativeId = t.completed && t.completedAt && t.completedBy ? operativeOf.get(t.completedBy) : undefined;
    if (operativeId) events.push({ operativeId, at: t.completedAt!, kind: 'task' });
  }
  const linked = await projects
    .find({ hackathonId: doc._id, ...accessFilter(viewer) }, { projection: { activity: 1, 'github.commitLog': 1 } })
    .limit(20)
    .toArray();
  const accounts = [...operativeOf.keys()].filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id));
  const people = accounts.length
    ? await users.find({ _id: { $in: accounts } }, { projection: { githubId: 1, githubRepos: 1 } }).toArray()
    : [];
  const byGitHub = new Map<number, string>();
  for (const p of people) {
    const operativeId = operativeOf.get(p._id.toHexString())!;
    for (const id of githubIdsOf(p)) byGitHub.set(id, operativeId);
  }
  for (const p of linked) {
    for (const a of p.activity ?? []) {
      const operativeId = operativeOf.get(a.actorId);
      if (operativeId) events.push({ operativeId, at: a.at, kind: 'update' });
    }
    for (const c of p.github?.commitLog ?? []) {
      const operativeId = byGitHub.get(c.githubId);
      if (operativeId) events.push({ operativeId, at: c.at, kind: 'commit' });
    }
  }
  return events.sort((a, b) => b.at.localeCompare(a.at));
}

/** The current and longest run of days in a row, from "YYYY-MM-DD" keys; today may still be empty */
export function streaksOf(days: Set<string>, today: string) {
  const shift = (key: string, n: number) => new Date(Date.parse(`${key}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  let longest = 0;
  for (const day of days) {
    if (day > today || days.has(shift(day, -1))) continue;
    let run = 1;
    while (days.has(shift(day, run)) && shift(day, run) <= today) run++;
    longest = Math.max(longest, run);
  }
  let current = 0;
  for (let key = days.has(today) ? today : shift(today, -1); days.has(key); key = shift(key, -1)) current++;
  return { current, longest };
}
