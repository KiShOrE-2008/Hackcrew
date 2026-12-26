import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Flame } from 'lucide-react';
import { ProfileActivity, ProfileHackathon } from '@/lib/types';
import {
  buildHeatmap,
  heatLevel,
  heatmapYears,
  heatStreaks,
  type HeatDay,
  type HeatFilter,
  type HeatRange,
  type HeatRef,
  type HeatTotals,
} from '@/lib/heatmap';

const FILTERS: { id: HeatFilter; label: string }[] = [
  { id: 'all', label: 'Everything' },
  { id: 'task', label: 'Tasks done' },
  { id: 'update', label: 'Project updates' },
  { id: 'commit', label: 'Commits' },
];

const LEVEL_CLASS = ['bg-heat-0', 'bg-heat-1', 'bg-heat-2', 'bg-heat-3', 'bg-heat-4'];
// Only every other weekday is labelled, as on other activity heatmaps
const WEEKDAY_LABELS = ['', 'Mon', '', 'Wed', '', 'Fri', ''];

// Squares keep a fixed gap and pick a whole-pixel size that fits the card; past the largest size the grid is
// centred, and below the smallest it scrolls sideways instead of shrinking further
const GAP = 3;
const MIN_CELL = 9;
const MAX_CELL = 12;
// The weekday column and the space between it and the squares
const LABEL_COLUMN = 30;
const MONTH_ROW = 18;
// A month label needs about this many weeks of room before the next one
const MONTH_LABEL_WEEKS = 3;

interface Props {
  hackathons: ProfileHackathon[];
  // The projects on the profile, to name the ones the activity was on
  projects: { id: string; title: string }[];
  // The person's own ticked-off tasks, project updates and commits
  activity: ProfileActivity[];
  // Where a hackathon or project in a day's details leads, when the viewer can open it
  linkFor?: (ref: HeatRef) => string | null;
  // Name used in the summary sentence, e.g. "You" or the person's first name
  subject: string;
}

interface Spot {
  week: number;
  day: number;
}

const fullDate = (d: Date) => d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "2 tasks done · 3 commits", leaving out what is zero */
function workText(w: { tasks: number; updates: number; commits: number }) {
  return [
    w.tasks ? `${plural(w.tasks, 'task')} done` : '',
    w.updates ? plural(w.updates, 'update') : '',
    w.commits ? plural(w.commits, 'commit') : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

interface DayLine {
  text: string;
  // The hackathon or project the line is about, which it can link to
  ref?: HeatRef;
  // Shown after the linked title, e.g. ": 2 tasks done"
  rest?: string;
}

/** What happened on a day, as short lines for the details box and screen readers */
function dayLines(day: HeatDay): DayLine[] {
  const named = day.work.reduce(
    (n, w) => ({ tasks: n.tasks + w.tasks, updates: n.updates + w.updates, commits: n.commits + w.commits }),
    { tasks: 0, updates: 0, commits: 0 }
  );
  // Work on something the viewer cannot see named (a hidden hackathon, say) is still counted
  const unnamed = { tasks: day.tasks - named.tasks, updates: day.updates - named.updates, commits: day.commits - named.commits };
  const running = day.running.filter((r) => !day.work.some((w) => w.ref.kind === r.kind && w.ref.id === r.id));
  return [
    ...day.won.map((ref) => ({ text: `Won ${ref.title}`, ref, rest: '' })),
    ...day.submitted.map((ref) => ({ text: `Submitted ${ref.title}`, ref, rest: '' })),
    ...day.work.map((w) => ({ text: `${w.ref.title}: ${workText(w)}`, ref: w.ref, rest: `: ${workText(w)}` })),
    ...(workText(unnamed) ? [{ text: `${day.work.length ? 'Other work' : 'Work'}: ${workText(unnamed)}` }] : []),
    ...running.map((ref) => ({ text: `Taking part in ${ref.title}`, ref, rest: '' })),
  ];
}

/** The totals line above the grid, leaving out what is zero */
function totalsText(t: HeatTotals) {
  return [
    plural(t.activeDays, 'active day'),
    t.hackathons ? plural(t.hackathons, 'hackathon') : '',
    t.tasks ? `${plural(t.tasks, 'task')} done` : '',
    t.updates ? plural(t.updates, 'project update') : '',
    t.commits ? plural(t.commits, 'commit') : '',
    t.submitted ? `${t.submitted} submitted` : '',
    t.wins ? plural(t.wins, 'win') : '',
  ].filter(Boolean);
}

export const ActivityHeatmap: React.FC<Props> = ({ hackathons, projects, activity, subject, linkFor }) => {
  // Captured once per mount so renders stay pure
  const [today] = useState(() => new Date());
  const [range, setRange] = useState<HeatRange>({ kind: 'recent' });
  const [filter, setFilter] = useState<HeatFilter>('all');
  // Only the kinds of work there is some of are offered
  const kinds = useMemo(() => FILTERS.filter((f) => f.id === 'all' || activity.some((a) => a.kind === f.id)), [activity]);
  const years = useMemo(() => heatmapYears(hackathons, activity, today), [hackathons, activity, today]);
  const { weeks, totals } = useMemo(
    () => buildHeatmap(hackathons, projects, activity, today, range, filter),
    [hackathons, projects, activity, today, range, filter]
  );
  const streaks = useMemo(() => heatStreaks(hackathons, activity, today), [hackathons, activity, today]);

  const wrapper = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLDivElement>(null);

  const [cell, setCell] = useState(10);
  const step = cell + GAP;
  // The day whose details are shown: from hovering, or kept open by a tap, click or the arrow keys
  const [active, setActive] = useState<Spot | null>(null);
  const [pinned, setPinned] = useState(false);
  const [tipPos, setTipPos] = useState<{ left: number; top: number } | null>(null);
  // Bumped when the squares scroll, so open details move with their square
  const [scrolled, setScrolled] = useState(0);

  // Square size from the space the card gives the grid
  useLayoutEffect(() => {
    const el = wrapper.current;
    if (!el) return;
    const fit = () => {
      const perWeek = Math.floor((el.clientWidth - LABEL_COLUMN + GAP) / weeks.length);
      setCell(Math.max(MIN_CELL, Math.min(MAX_CELL, perWeek - GAP)));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [weeks.length]);

  // Start scrolled to the most recent weeks when the grid is wider than the screen
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollLeft = scroller.current.scrollWidth;
  }, [cell, range]);

  const pickRange = (value: string) => {
    setActive(null);
    setPinned(false);
    setRange(value === 'recent' ? { kind: 'recent' } : { kind: 'year', year: Number(value) });
  };
  const pickFilter = (value: HeatFilter) => {
    setActive(null);
    setPinned(false);
    setFilter(value);
  };

  // The first and last days that can be chosen (not padding, not still to come)
  const [firstSpot, lastSpot] = useMemo<[Spot, Spot]>(() => {
    const spots = weeks.flatMap((week, w) => week.map((day, d) => ({ w, d, blank: day.blank })));
    const open = spots.filter((s) => !s.blank);
    const a = open[0] ?? spots[0];
    const b = open[open.length - 1] ?? spots[spots.length - 1];
    return [
      { week: a.w, day: a.d },
      { week: b.w, day: b.d },
    ];
  }, [weeks]);

  // A month label sits above the week holding the 1st of that month (the first week takes its own month),
  // unless the next label is too close, as happens to a part-month at the start
  const monthLabels = useMemo(() => {
    const starts = weeks.flatMap((week, i) => {
      const first = week.find((d) => d.date.getDate() === 1) ?? (i === 0 ? week[6] : undefined);
      return first ? [{ i, date: first.date }] : [];
    });
    return starts
      .filter((s, n) => (starts[n + 1]?.i ?? weeks.length) - s.i >= MONTH_LABEL_WEEKS)
      .map((s) => ({ i: s.i, label: s.date.toLocaleDateString('en-US', { month: 'short' }) }));
  }, [weeks]);

  const period = range.kind === 'recent' ? 'in the last year' : `in ${range.year}`;
  const summary =
    totals.activeDays === 0
      ? `${subject} had no hackathon activity ${period}.`
      : `${subject} ${subject === 'You' ? 'were' : 'was'} active on ${plural(totals.activeDays, 'day')} ${period}: ${totalsText(
          totals
        )
          .slice(1)
          .join(', ')}.`;

  const activeDay = active ? weeks[active.week]?.[active.day] : undefined;

  // Place the details above the chosen square, kept inside the card
  useLayoutEffect(() => {
    if (!active || !wrapper.current || !grid.current || !tip.current) {
      setTipPos(null);
      return;
    }
    const box = wrapper.current.getBoundingClientRect();
    const g = grid.current.getBoundingClientRect();
    const centre = g.left - box.left + active.week * step + cell / 2;
    const width = tip.current.offsetWidth;
    const left = Math.max(0, Math.min(box.width - width, centre - width / 2));
    const top = g.top - box.top + active.day * step - tip.current.offsetHeight - 6;
    setTipPos({ left, top });
  }, [active, cell, step, scrolled]);

  // A kept-open detail closes on a tap or click anywhere else, or with Escape
  useEffect(() => {
    if (!pinned) return;
    const close = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!grid.current?.contains(target) && !tip.current?.contains(target)) {
        setPinned(false);
        setActive(null);
      }
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [pinned]);

  /** The square under a point, or null for padding and days still to come */
  const spotAt = (clientX: number, clientY: number): Spot | null => {
    const g = grid.current!.getBoundingClientRect();
    const week = Math.min(weeks.length - 1, Math.max(0, Math.floor((clientX - g.left) / step)));
    const day = Math.min(6, Math.max(0, Math.floor((clientY - g.top) / step)));
    return weeks[week][day].blank ? null : { week, day };
  };

  const same = (a: Spot | null, b: Spot | null) => a?.week === b?.week && a?.day === b?.day;
  const order = (s: Spot) => s.week * 7 + s.day;

  /** Keeps a square in view when the arrow keys move past the visible weeks */
  const reveal = (spot: Spot) => {
    const s = scroller.current;
    if (!s) return;
    const x = spot.week * step;
    if (x < s.scrollLeft) s.scrollLeft = x;
    else if (x + cell > s.scrollLeft + s.clientWidth) s.scrollLeft = x + cell - s.clientWidth;
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      setPinned(false);
      setActive(null);
      return;
    }
    const from = active ?? lastSpot;
    let next: Spot | null = null;
    if (e.key === 'ArrowLeft') next = { week: from.week - 1, day: from.day };
    else if (e.key === 'ArrowRight') next = { week: from.week + 1, day: from.day };
    else if (e.key === 'ArrowUp') next = { week: from.week, day: from.day - 1 };
    else if (e.key === 'ArrowDown') next = { week: from.week, day: from.day + 1 };
    else if (e.key === 'Home') next = firstSpot;
    else if (e.key === 'End') next = lastSpot;
    if (!next) return;
    e.preventDefault();
    // Up and down step into the week before or after at the ends of a column
    if (next.day < 0) next = { week: next.week - 1, day: 6 };
    if (next.day > 6) next = { week: next.week + 1, day: 0 };
    // Never onto padding or days still to come
    if (order(next) < order(firstSpot)) next = firstSpot;
    if (order(next) > order(lastSpot)) next = lastSpot;
    setActive(next);
    setPinned(true);
    reveal(next);
  };

  const gridWidth = weeks.length * step - GAP;
  const gridHeight = 7 * step - GAP;

  return (
    <div ref={wrapper} className="relative">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <p className="text-sm text-ink-2">{totalsText(totals).join(' · ')}</p>
          {streaks.longest > 1 && (
            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-3">
              <Flame size={13} className={streaks.current > 1 ? 'text-warn' : ''} aria-hidden="true" />
              {streaks.current > 1
                ? `${streaks.current}-day streak${streaks.today ? '' : ', keep it going today'}`
                : 'No streak right now'}
              {' · '}
              Longest {plural(streaks.longest, 'day')}
            </p>
          )}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {kinds.length > 2 && (
            <label className="flex items-center gap-2 text-sm text-ink-3">
              <span className="sr-only">Count</span>
              <select
                value={filter}
                onChange={(e) => pickFilter(e.target.value as HeatFilter)}
                className="field tap w-auto py-1 pr-8"
              >
                {kinds.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {years.length > 0 && (
            <label className="flex items-center gap-2 text-sm text-ink-3">
              <span className="sr-only">Show</span>
              <select
                value={range.kind === 'recent' ? 'recent' : String(range.year)}
                onChange={(e) => pickRange(e.target.value)}
                className="field tap w-auto py-1 pr-8"
              >
                <option value="recent">Last 12 months</option>
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      </div>

      <div className="mt-3 flex justify-center">
        {/* Weekday labels stay put while the squares scroll */}
        <div
          className="shrink-0 grid text-[0.625rem] leading-none text-ink-3"
          style={{
            width: LABEL_COLUMN,
            paddingTop: MONTH_ROW,
            gridTemplateRows: `repeat(7, ${cell}px)`,
            rowGap: GAP,
          }}
          aria-hidden="true"
        >
          {WEEKDAY_LABELS.map((label, i) => (
            <span key={i} className="flex items-center">
              {label}
            </span>
          ))}
        </div>

        <div ref={scroller} className="min-w-0 overflow-x-auto pb-1" onScroll={() => active && setScrolled((n) => n + 1)}>
          <div className="relative text-xs text-ink-3" style={{ width: gridWidth, height: MONTH_ROW }} aria-hidden="true">
            {monthLabels.map(({ i, label }) => (
              <span key={i} className="absolute top-0 whitespace-nowrap" style={{ left: i * step }}>
                {label}
              </span>
            ))}
          </div>

          <div
            ref={grid}
            tabIndex={0}
            role="group"
            aria-roledescription="activity heatmap"
            aria-label={`${summary} Use the arrow keys to read each day.`}
            onKeyDown={onKeyDown}
            onPointerMove={(e) => {
              if (e.pointerType !== 'mouse' || pinned) return;
              const spot = spotAt(e.clientX, e.clientY);
              if (!same(spot, active)) setActive(spot);
            }}
            onPointerLeave={(e) => {
              if (e.pointerType === 'mouse' && !pinned) setActive(null);
            }}
            onClick={(e) => {
              const spot = spotAt(e.clientX, e.clientY);
              // A second tap on the same square closes it again
              if (!spot || (pinned && same(spot, active))) {
                setPinned(false);
                setActive(null);
              } else {
                setActive(spot);
                setPinned(true);
              }
            }}
            className="grid cursor-pointer rounded-[3px] outline-offset-2"
            style={{
              width: gridWidth,
              height: gridHeight,
              gridAutoFlow: 'column',
              gridTemplateRows: `repeat(7, ${cell}px)`,
              gridAutoColumns: `${cell}px`,
              gap: GAP,
            }}
          >
            {weeks.flatMap((week, w) =>
              week.map((day, d) => {
                // Submission and win days are painted in their own colour (a win outranks a submission), so they
                // stand out from even the busiest days; the details still give the day's work
                const fill = day.blank
                  ? 'bg-transparent'
                  : day.won.length
                    ? 'bg-warn'
                    : day.submitted.length
                      ? 'bg-ok'
                      : LEVEL_CLASS[heatLevel(day.score)];
                return (
                  <span
                    key={day.date.toISOString()}
                    className={`rounded-[2px] ${fill} ${
                      active?.week === w && active.day === d ? 'ring-2 ring-ink ring-offset-1 ring-offset-surface' : ''
                    }`}
                  />
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Read out as the arrow keys move */}
      <p className="sr-only" aria-live="polite">
        {pinned && activeDay
          ? `${fullDate(activeDay.date)}: ${
              dayLines(activeDay)
                .map((l) => l.text)
                .join('. ') || 'nothing recorded'
            }`
          : ''}
      </p>

      {activeDay && (
        <div
          ref={tip}
          // Kept open, the details can be clicked through to the hackathon or project
          className={`${pinned ? '' : 'pointer-events-none'} absolute z-10 w-max max-w-72 bg-ink text-paper text-xs rounded-lg px-2.5 py-1.5 shadow-lg`}
          style={tipPos ? { left: tipPos.left, top: tipPos.top } : { left: 0, top: 0, visibility: 'hidden' }}
          // The live region above reads the same out
          aria-hidden={pinned ? undefined : true}
        >
          <p className="font-semibold">{fullDate(activeDay.date)}</p>
          {(() => {
            const lines = dayLines(activeDay);
            if (!lines.length) return <p className="opacity-80">Nothing recorded</p>;
            return (
              <>
                {lines.slice(0, 5).map((line) => {
                  const to = pinned && line.ref && linkFor?.(line.ref);
                  return (
                    <p key={line.text} className="truncate opacity-80">
                      {to && line.ref ? (
                        <>
                          {line.text.slice(0, line.text.length - line.ref.title.length - (line.rest ?? '').length)}
                          <Link to={to} className="tap-area underline underline-offset-2 hover:opacity-100">
                            {line.ref.title}
                          </Link>
                          {line.rest}
                        </>
                      ) : (
                        line.text
                      )}
                    </p>
                  );
                })}
                {lines.length > 5 && <p className="opacity-80">and {lines.length - 5} more</p>}
                {!pinned && linkFor && lines.some((l) => l.ref && linkFor(l.ref)) && (
                  <p className="mt-0.5 opacity-60">Click to open</p>
                )}
              </>
            );
          })()}
        </div>
      )}

      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-ink-3" aria-hidden="true">
        <span className="flex items-center gap-3">
          <span className="flex items-center gap-1.5">
            <span className="w-[10px] h-[10px] rounded-[2px] bg-ok" /> Submitted
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-[10px] h-[10px] rounded-[2px] bg-warn" /> Won
          </span>
        </span>
        <span className="flex items-center gap-1">
          <span className="mr-1">Less</span>
          {LEVEL_CLASS.map((c) => (
            <span key={c} className={`w-[10px] h-[10px] rounded-[2px] ${c}`} />
          ))}
          <span className="ml-1">More</span>
        </span>
      </div>
    </div>
  );
};
