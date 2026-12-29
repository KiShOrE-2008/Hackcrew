/* What the chat bots (Telegram and Discord) answer with: a person's deadlines and the open work assigned to them */
import type { ObjectId } from 'mongodb';
import { collections } from './db.js';
import { accessFilter } from './models.js';

const DAY = 24 * 60 * 60 * 1000;

/** The most lines a bot answers with */
export const MAX_LINES = 10;

/** "in 3 days", "in 5 hours", "2 days late"; days left round up, as in the reminders */
export function relative(iso: string, now: number) {
  const diff = new Date(iso).getTime() - now;
  const abs = Math.abs(diff);
  const [n, unit] = abs >= DAY ? [diff > 0 ? Math.ceil(abs / DAY) : Math.floor(abs / DAY), 'day'] : [Math.max(1, Math.round(abs / (60 * 60 * 1000))), 'hour'];
  const text = `${n} ${unit}${n === 1 ? '' : 's'}`;
  return diff < 0 ? `${text} late` : `in ${text}`;
}

export const openTasksText = (open: number) => (open ? `${open} ${open === 1 ? 'task' : 'tasks'} open` : 'no open tasks');

/** Unfinished hackathons with a deadline: upcoming first, soonest at the top; missed ones after them, latest first */
export async function deadlinesOf(userId: ObjectId, now: number) {
  const { hackathons } = await collections();
  const docs = await hackathons
    .find(
      { ...accessFilter(userId), status: { $in: ['not_started', 'in_progress'] }, submissionDeadline: { $ne: null } },
      { projection: { title: 1, submissionDeadline: 1, tasks: 1 } }
    )
    .toArray();
  const all = docs.map((h) => ({
    title: h.title,
    deadline: h.submissionDeadline!,
    time: new Date(h.submissionDeadline!).getTime(),
    open: (h.tasks ?? []).filter((t) => !t.completed).length,
  }));
  return [...all.filter((h) => h.time >= now).sort((a, b) => a.time - b.time), ...all.filter((h) => h.time < now).sort((a, b) => b.time - a.time)];
}

/** The same tasks as the My tasks page: hackathon tasks given to this person's place on the team, and project cards */
export async function openTasksOf(userId: ObjectId) {
  const me = userId.toHexString();
  const { hackathons, projects } = await collections();
  const [hackathonDocs, projectDocs] = await Promise.all([
    hackathons.find(accessFilter(userId), { projection: { title: 1, tasks: 1, operatives: 1 } }).toArray(),
    projects.find({ ...accessFilter(userId), 'tasks.assigneeId': me }, { projection: { title: 1, tasks: 1 } }).toArray(),
  ]);
  return [
    ...hackathonDocs.flatMap((h) => {
      const mine = new Set((h.operatives ?? []).filter((o) => o.userId === me).map((o) => o.id));
      return (h.tasks ?? [])
        .filter((t) => !t.completed && t.assigneeId && mine.has(t.assigneeId))
        .map((t) => ({ title: t.title, dueDate: t.dueDate ?? null, source: h.title, kind: 'hackathon' as const, parentId: h._id, id: t.id }));
    }),
    ...projectDocs.flatMap((p) =>
      p.tasks
        .filter((t) => t.assigneeId === me && t.column !== 'done')
        .map((t) => ({ title: t.title, dueDate: t.dueDate, source: p.title, kind: 'project' as const, parentId: p._id, id: t.id }))
    ),
  ].sort((a, b) => (a.dueDate ? Date.parse(a.dueDate) : Infinity) - (b.dueDate ? Date.parse(b.dueDate) : Infinity) || 0);
}
