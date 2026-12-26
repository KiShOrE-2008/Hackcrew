import { HackathonView, ProfileActivity, ProfileHackathon, TeamActivity } from './types';

// A hackathon that runs longer than this is counted only for its first weeks, so one long event can't fill the year
const MAX_SPAN_DAYS = 60;
// The year picker goes back at most this many years
const MAX_YEARS = 5;

/** The last twelve months up to this week, or one calendar year */
export type HeatRange = { kind: 'recent' } | { kind: 'year'; year: number };

/** Everything, or only one kind of work (which leaves out taking part, submissions and wins) */
export type HeatFilter = 'all' | ProfileActivity['kind'];

/** A hackathon or project the details of a day can name and link to */
export interface HeatRef {
  kind: 'hackathon' | 'project';
  id: string;
  title: string;
}

/** What the person did on one hackathon or project that day */
export interface HeatWork {
  ref: HeatRef;
  tasks: number;
  updates: number;
  commits: number;
}

export interface HeatDay {
  date: Date;
  // Hackathons running that day (kickoff to the later of the deadline and the final presentation)
  running: HeatRef[];
  // Hackathon tasks the person ticked off, their other updates to projects, and their commits
  tasks: number;
  updates: number;
  commits: number;
  // The same work, by hackathon or project, busiest first
  work: HeatWork[];
  // Hackathons submitted, and won, that day
  submitted: HeatRef[];
  won: HeatRef[];
  // How much happened, which sets the colour (see heatLevel)
  score: number;
  // Days after today, and the padding days of a calendar year's first and last week, are drawn empty
  blank: boolean;
}

export interface HeatTotals {
  hackathons: number;
  activeDays: number;
  tasks: number;
  updates: number;
  commits: number;
  submitted: number;
  wins: number;
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

/** Ticking off a task counts 2, each project update or commit 1 */
const workScore = (w: { tasks: number; updates: number; commits: number }) => w.tasks * 2 + w.updates + w.commits;

/**
 * A day's score: taking part counts a little, finished work counts more, and submitting or winning the most.
 * One running hackathon is 1; then the work (see workScore), and 3 for each submission or win
 */
const scoreOf = (d: HeatDay) => (d.running.length ? 1 : 0) + workScore(d) + (d.submitted.length + d.won.length) * 3;

/** 0 for a quiet day, then four steps: 1, 2–3, 4–6, 7 or more */
export const heatLevel = (score: number) => (score <= 0 ? 0 : score === 1 ? 1 : score <= 3 ? 2 : score <= 6 ? 3 : 4);

/** The day a result belongs to: the final presentation, or the deadline when there was none */
const resultDay = (h: ProfileHackathon) => h.finalPresentationDate ?? h.submissionDeadline;

const hackathonRef = (h: { id: string; title: string }): HeatRef => ({ kind: 'hackathon', id: h.id, title: h.title });

/** The last day a hackathon is counted as running: its deadline or final presentation, at most MAX_SPAN_DAYS in */
function lastRunningDay(h: Pick<ProfileHackathon, 'kickoffDate' | 'submissionDeadline' | 'finalPresentationDate'>) {
  const start = startOfDay(new Date(h.kickoffDate));
  const finish = [h.submissionDeadline, h.finalPresentationDate]
    .filter((v): v is string => Boolean(v))
    .map((v) => startOfDay(new Date(v)).getTime())
    .reduce((a, b) => Math.max(a, b), start.getTime());
  const capped = new Date(start);
  capped.setDate(capped.getDate() + MAX_SPAN_DAYS - 1);
  return new Date(Math.min(finish, capped.getTime()));
}

/**
 * One column per week (columns start on Sunday): the last year ending with the current week, or the weeks
 * covering one calendar year
 */
export function buildHeatmap(
  hackathons: ProfileHackathon[],
  projects: { id: string; title: string }[],
  activity: ProfileActivity[],
  today: Date,
  range: HeatRange,
  filter: HeatFilter = 'all'
) {
  if (filter !== 'all') {
    activity = activity.filter((a) => a.kind === filter);
    hackathons = [];
  }
  const end = startOfDay(today);
  let rangeStart: Date;
  let rangeEnd: Date;
  if (range.kind === 'year') {
    rangeStart = new Date(range.year, 0, 1);
    rangeEnd = new Date(range.year, 11, 31);
  } else {
    rangeEnd = end;
    rangeStart = new Date(end);
    rangeStart.setDate(rangeStart.getDate() - 52 * 7 - rangeStart.getDay());
  }
  const first = new Date(rangeStart);
  first.setDate(first.getDate() - first.getDay());
  const lastShown = new Date(rangeEnd);
  lastShown.setDate(lastShown.getDate() + (6 - rangeEnd.getDay()));

  // Step by calendar date (not 24 hours) so daylight-saving changes never skip or repeat a day
  const days = new Map<string, HeatDay>();
  const weeks: HeatDay[][] = [];
  for (const d = new Date(first); d <= lastShown; d.setDate(d.getDate() + 1)) {
    const day: HeatDay = {
      date: new Date(d),
      running: [],
      tasks: 0,
      updates: 0,
      commits: 0,
      work: [],
      submitted: [],
      won: [],
      score: 0,
      blank: d > end || d < rangeStart || d > rangeEnd,
    };
    days.set(dayKey(day.date), day);
    if (d.getDay() === 0) weeks.push([]);
    weeks[weeks.length - 1].push(day);
  }
  const dayOf = (iso: string | null) => {
    const day = iso ? days.get(dayKey(new Date(iso))) : undefined;
    return day && !day.blank ? day : undefined;
  };

  const counted = new Set<string>();
  for (const h of hackathons) {
    const ref = hackathonRef(h);
    const last = lastRunningDay(h).getTime();
    for (const d = startOfDay(new Date(h.kickoffDate)); d.getTime() <= last; d.setDate(d.getDate() + 1)) {
      const day = days.get(dayKey(d));
      if (day && !day.blank) {
        day.running.push(ref);
        counted.add(h.id);
      }
    }
    dayOf(h.submittedAt)?.submitted.push(ref);
    if (h.result.outcome === 'winner') dayOf(resultDay(h))?.won.push(ref);
  }

  const refs = new Map<string, HeatRef>([
    ...hackathons.map((h) => [`hackathon:${h.id}`, hackathonRef(h)] as const),
    ...projects.map((p) => [`project:${p.id}`, { kind: 'project', id: p.id, title: p.title } as HeatRef] as const),
  ]);
  for (const a of activity) {
    const day = dayOf(a.at);
    if (!day) continue;
    if (a.kind === 'task') day.tasks++;
    else if (a.kind === 'commit') day.commits++;
    else day.updates++;
    const ref = refs.get(a.hackathonId ? `hackathon:${a.hackathonId}` : `project:${a.projectId}`);
    if (!ref) continue;
    let item = day.work.find((w) => w.ref.kind === ref.kind && w.ref.id === ref.id);
    if (!item) day.work.push((item = { ref, tasks: 0, updates: 0, commits: 0 }));
    if (a.kind === 'task') item.tasks++;
    else if (a.kind === 'commit') item.commits++;
    else item.updates++;
  }

  const shown = [...days.values()].filter((d) => !d.blank);
  for (const d of shown) {
    d.score = scoreOf(d);
    d.work.sort((a, b) => workScore(b) - workScore(a));
  }
  const totals: HeatTotals = {
    hackathons: counted.size,
    activeDays: shown.filter((d) => d.score > 0).length,
    tasks: shown.reduce((n, d) => n + d.tasks, 0),
    updates: shown.reduce((n, d) => n + d.updates, 0),
    commits: shown.reduce((n, d) => n + d.commits, 0),
    submitted: shown.reduce((n, d) => n + d.submitted.length, 0),
    wins: shown.reduce((n, d) => n + d.won.length, 0),
  };
  return { weeks, totals };
}

/** The calendar years with anything in them, newest first, always including this one */
export function heatmapYears(hackathons: ProfileHackathon[], activity: ProfileActivity[], today: Date) {
  const current = today.getFullYear();
  const years = new Set<number>([current]);
  for (const h of hackathons) years.add(new Date(h.kickoffDate).getFullYear());
  for (const a of activity) years.add(new Date(a.at).getFullYear());
  return [...years].filter((y) => y <= current && y > current - MAX_YEARS).sort((a, b) => b - a);
}

/**
 * Days in a row with work done: a task ticked off, a project update, a commit, a submission or a win (taking part
 * alone does not count). The current streak still counts when today has nothing yet but yesterday had something
 */
export function heatStreaks(hackathons: ProfileHackathon[], activity: ProfileActivity[], today: Date) {
  const worked = new Set<string>();
  for (const a of activity) worked.add(dayKey(new Date(a.at)));
  for (const h of hackathons) {
    if (h.submittedAt) worked.add(dayKey(new Date(h.submittedAt)));
    const won = resultDay(h);
    if (h.result.outcome === 'winner' && won) worked.add(dayKey(new Date(won)));
  }
  const end = startOfDay(today);
  const times = [...worked]
    .map((k) => {
      const [y, m, d] = k.split('-').map(Number);
      return new Date(y, m, d);
    })
    .filter((d) => d <= end)
    .sort((a, b) => a.getTime() - b.getTime());

  let longest = 0;
  let run = 0;
  let previous: Date | null = null;
  for (const d of times) {
    const next = previous && new Date(previous.getFullYear(), previous.getMonth(), previous.getDate() + 1);
    run = next && next.getTime() === d.getTime() ? run + 1 : 1;
    longest = Math.max(longest, run);
    previous = d;
  }
  // Count back from today, or from yesterday when nothing has happened yet today
  let current = 0;
  const d = new Date(end);
  if (!worked.has(dayKey(d))) d.setDate(d.getDate() - 1);
  while (worked.has(dayKey(d))) {
    current++;
    d.setDate(d.getDate() - 1);
  }
  return { current, longest, today: worked.has(dayKey(end)) };
}

// --- The team heatmap on a hackathon page -------------------------------------------------------------------------

export interface TeamCell {
  date: Date;
  tasks: number;
  updates: number;
  commits: number;
  score: number;
}

export interface TeamRow {
  operativeId: string;
  name: string;
  cells: TeamCell[];
  totals: { tasks: number; updates: number; commits: number; activeDays: number };
}

/**
 * One row per teammate who has joined, one column per day of the hackathon: from kickoff to its deadline or final
 * presentation, or to today while it is still running. Empty until the hackathon has started
 */
export function buildTeamHeatmap(hackathon: HackathonView, activity: TeamActivity[], today: Date) {
  const start = startOfDay(new Date(hackathon.kickoffDate));
  const end = new Date(Math.min(lastRunningDay(hackathon).getTime(), startOfDay(today).getTime()));
  const dates: Date[] = [];
  for (const d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) dates.push(new Date(d));
  const column = new Map(dates.map((d, i) => [dayKey(d), i]));

  const rows: TeamRow[] = hackathon.operatives
    .filter((o) => o.userId && !o.invitePending)
    .map((o) => ({
      operativeId: o.id,
      name: o.name,
      cells: dates.map((date) => ({ date, tasks: 0, updates: 0, commits: 0, score: 0 })),
      totals: { tasks: 0, updates: 0, commits: 0, activeDays: 0 },
    }));
  const rowOf = new Map(rows.map((r) => [r.operativeId, r]));
  for (const a of activity) {
    const row = rowOf.get(a.operativeId);
    const i = column.get(dayKey(new Date(a.at)));
    if (!row || i === undefined) continue;
    const cell = row.cells[i];
    if (a.kind === 'task') cell.tasks++;
    else if (a.kind === 'commit') cell.commits++;
    else cell.updates++;
  }
  for (const row of rows) {
    for (const cell of row.cells) {
      cell.score = workScore(cell);
      row.totals.tasks += cell.tasks;
      row.totals.updates += cell.updates;
      row.totals.commits += cell.commits;
      if (cell.score > 0) row.totals.activeDays++;
    }
  }
  return { dates, rows };
}
