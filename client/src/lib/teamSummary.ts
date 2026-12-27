import { HackathonView, TeamActivity } from './types';

const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/**
 * What the team got done on one day, as text to read or paste into the team chat: who ticked off which tasks, how
 * many project updates and commits each person made, and what is overdue. Put together from the activity, no AI
 */
export function teamDaySummary(h: HackathonView, activity: TeamActivity[], day: Date, now = new Date()) {
  const lines: string[] = [];
  const people = h.operatives.filter((o) => o.userId && !o.invitePending);
  for (const person of people) {
    const done = h.tasks.filter((t) => t.completed && t.completedBy === person.userId && t.completedAt && sameDay(new Date(t.completedAt), day));
    const theirs = activity.filter((a) => a.operativeId === person.id && sameDay(new Date(a.at), day));
    const updates = theirs.filter((a) => a.kind === 'update').length;
    const commits = theirs.filter((a) => a.kind === 'commit').length;
    const parts = [
      done.length ? `ticked off ${done.map((t) => `“${t.title}”`).join(', ')}` : '',
      updates ? plural(updates, 'project update') : '',
      commits ? plural(commits, 'commit') : '',
    ].filter(Boolean);
    lines.push(`- ${person.name}: ${parts.length ? parts.join('; ') : 'nothing recorded'}`);
  }
  const overdue = h.tasks.filter((t) => !t.completed && t.dueDate && new Date(t.dueDate) < now);
  const open = h.tasks.filter((t) => !t.completed).length;
  const heading = `${h.title}, ${day.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}`;
  const footer = [
    `${plural(open, 'task')} still open`,
    overdue.length ? `overdue: ${overdue.slice(0, 5).map((t) => `“${t.title}”${t.assigneeName && t.assigneeName !== 'Unassigned' ? ` (${t.assigneeName})` : ''}`).join(', ')}` : '',
  ].filter(Boolean);
  const anything = lines.some((l) => !l.endsWith('nothing recorded'));
  return { text: `${heading}\n${lines.join('\n')}\n${footer.join('; ')}.`, anything };
}
