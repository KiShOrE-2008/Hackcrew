import { FreeRange, TeammateHours } from './types';

/*
 * The arithmetic behind "When are we free?". Times are minutes since 1970, so everyone's hours line up whatever
 * their time zone; only the display is local.
 */

export const minutesOf = (d: Date) => Math.floor(d.getTime() / 60_000);

/** Sorted, with touching and overlapping stretches joined */
export function joinRanges(ranges: FreeRange[]): FreeRange[] {
  const out: FreeRange[] = [];
  for (const [start, end] of [...ranges].sort((a, b) => a[0] - b[0])) {
    const last = out.at(-1);
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else out.push([start, end]);
  }
  return out;
}

export const covers = (ranges: FreeRange[], start: number, end: number) => ranges.some((r) => r[0] <= start && r[1] >= end);

/** The ranges with one stretch marked as free, or no longer free */
export function setFree(ranges: FreeRange[], start: number, end: number, free: boolean): FreeRange[] {
  const rest = ranges.flatMap(([a, b]): FreeRange[] => [
    ...(a < start ? [[a, Math.min(b, start)] as FreeRange] : []),
    ...(b > end ? [[Math.max(a, end), b] as FreeRange] : []),
  ]);
  return joinRanges(free ? [...rest, [start, end]] : rest);
}

export interface SharedTime {
  start: number;
  end: number;
  // Names of the people free for all of it
  names: string[];
}

/**
 * The best times to work together from now on: the most people first, then the soonest. Stretches of at least
 * minMinutes with at least two people in them
 */
export function sharedTimes(people: TeammateHours[], now: number, minMinutes = 60): SharedTime[] {
  const marked = people.filter((p) => p.ranges?.length);
  const edges = [...new Set([now, ...marked.flatMap((p) => p.ranges!.flat())])].filter((t) => t >= now).sort((a, b) => a - b);
  // Stretch by stretch: who is free between one edge and the next
  const steps = edges.slice(0, -1).map((start, i) => ({
    start,
    end: edges[i + 1],
    who: new Set(marked.filter((p) => covers(p.ranges!, start, edges[i + 1])).map((p) => p.operativeId)),
  }));
  const found = new Map<string, SharedTime & { count: number }>();
  steps.forEach((step, i) => {
    if (step.who.size < 2) return;
    // As long as this whole group stays free, in both directions
    const holds = (j: number) => steps[j] && [...step.who].every((id) => steps[j].who.has(id));
    let from = i;
    let to = i;
    while (holds(from - 1)) from--;
    while (holds(to + 1)) to++;
    const start = steps[from].start;
    const end = steps[to].end;
    if (end - start < minMinutes) return;
    const names = marked.filter((p) => step.who.has(p.operativeId)).map((p) => p.name);
    found.set(`${start}-${end}-${[...step.who].join()}`, { start, end, names, count: names.length });
  });
  return [...found.values()].sort((a, b) => b.count - a.count || a.start - b.start).map(({ count: _count, ...t }) => t);
}

/** "Sat, Jan 3, 6:00 PM – 9:00 PM", in the reader's own time */
export function describeTime({ start, end }: Pick<SharedTime, 'start' | 'end'>) {
  const from = new Date(start * 60_000);
  const to = new Date(end * 60_000);
  const time = (d: Date) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const day = (d: Date) => d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  // Midnight ends the day before it, rather than starting the next one
  const sameDay = day(from) === day(new Date(to.getTime() - 1));
  return `${day(from)}, ${time(from)} – ${sameDay ? '' : `${day(to)}, `}${time(to)}`;
}
