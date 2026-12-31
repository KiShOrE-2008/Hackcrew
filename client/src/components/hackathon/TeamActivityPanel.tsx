import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { HackathonView, TeamActivity } from '@/lib/types';
import { api } from '@/lib/api';
import { buildTeamHeatmap, heatLevel, type TeamCell } from '@/lib/heatmap';
import { teamDaySummary } from '@/lib/teamSummary';
import { Copy } from 'lucide-react';
import { Menu } from '@/components/ui/Menu';

const LEVEL_CLASS = ['bg-heat-0', 'bg-heat-1', 'bg-heat-2', 'bg-heat-3', 'bg-heat-4'];
const CELL = 14;
const GAP = 3;
const STEP = CELL + GAP;
const DATE_ROW = 18;
// A date label every week, starting on kickoff
const LABEL_EVERY = 7;

interface Spot {
  row: number;
  col: number;
}

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
const shortDate = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const longDate = (d: Date) => d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

function workText(w: { tasks: number; updates: number; commits: number }) {
  return (
    [
      w.tasks ? `${plural(w.tasks, 'task')} done` : '',
      w.updates ? plural(w.updates, 'project update') : '',
      w.commits ? plural(w.commits, 'commit') : '',
    ]
      .filter(Boolean)
      .join(' · ') || 'nothing recorded'
  );
}

interface Props {
  hackathon: HackathonView;
}

/**
 * Who on the team did what, day by day through the hackathon: tasks ticked off here, and updates and commits on its
 * linked projects. Shown once the hackathon has started
 */
export const TeamActivityPanel: React.FC<Props> = ({ hackathon }) => {
  const [today] = useState(() => new Date());
  const [activity, setActivity] = useState<TeamActivity[] | null>(null);
  const [failed, setFailed] = useState(false);
  const started = new Date(hackathon.kickoffDate) <= today;

  // Read again whenever the hackathon is saved, so ticking off a task shows here at once
  useEffect(() => {
    if (!started) return;
    let live = true;
    api
      .getTeamActivity(hackathon.id)
      .then((a) => live && (setActivity(a), setFailed(false)))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [hackathon.id, hackathon.version, started]);

  const { dates, rows } = useMemo(
    () => buildTeamHeatmap(hackathon, activity ?? [], today),
    [hackathon, activity, today]
  );

  const scroller = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<Spot | null>(null);
  const [pinned, setPinned] = useState(false);

  // Start at the latest days when the hackathon is longer than the card is wide
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollLeft = scroller.current.scrollWidth;
  }, [dates.length, activity]);

  // Who still has work open: unfinished tasks by assignee, with how many are past their due date
  const load = useMemo(() => {
    const byPerson = new Map<string, { name: string; open: number; overdue: number }>();
    for (const t of hackathon.tasks) {
      if (t.completed) continue;
      const who = hackathon.operatives.find((o) => o.id === t.assigneeId);
      const key = who?.id ?? '';
      const entry = byPerson.get(key) ?? { name: who?.name ?? 'Unassigned', open: 0, overdue: 0 };
      entry.open++;
      if (t.dueDate && new Date(t.dueDate) < today) entry.overdue++;
      byPerson.set(key, entry);
    }
    return [...byPerson.values()].sort((a, b) => b.open - a.open);
  }, [hackathon.tasks, hackathon.operatives, today]);

  // The day summary: today or yesterday
  const [summaryDay, setSummaryDay] = useState<0 | 1>(0);
  const [copied, setCopied] = useState(false);
  const daySummary = useMemo(() => {
    const day = new Date(today);
    day.setDate(day.getDate() - summaryDay);
    return teamDaySummary(hackathon, activity ?? [], day, today);
  }, [hackathon, activity, today, summaryDay]);

  if (!started || rows.length === 0 || dates.length === 0) return null;

  const spotAt = (x: number, y: number): Spot => {
    const g = grid.current!.getBoundingClientRect();
    return {
      row: Math.min(rows.length - 1, Math.max(0, Math.floor((y - g.top) / STEP))),
      col: Math.min(dates.length - 1, Math.max(0, Math.floor((x - g.left) / STEP))),
    };
  };
  const same = (a: Spot | null, b: Spot | null) => a?.row === b?.row && a?.col === b?.col;

  const reveal = (spot: Spot) => {
    const s = scroller.current;
    if (!s) return;
    const x = spot.col * STEP;
    if (x < s.scrollLeft) s.scrollLeft = x;
    else if (x + CELL > s.scrollLeft + s.clientWidth) s.scrollLeft = x + CELL - s.clientWidth;
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      setActive(null);
      setPinned(false);
      return;
    }
    const from = active ?? { row: 0, col: dates.length - 1 };
    const moves: Record<string, Spot> = {
      ArrowLeft: { row: from.row, col: from.col - 1 },
      ArrowRight: { row: from.row, col: from.col + 1 },
      ArrowUp: { row: from.row - 1, col: from.col },
      ArrowDown: { row: from.row + 1, col: from.col },
      Home: { row: from.row, col: 0 },
      End: { row: from.row, col: dates.length - 1 },
    };
    const next = moves[e.key];
    if (!next) return;
    e.preventDefault();
    const spot = {
      row: Math.min(rows.length - 1, Math.max(0, next.row)),
      col: Math.min(dates.length - 1, Math.max(0, next.col)),
    };
    setActive(spot);
    setPinned(true);
    reveal(spot);
  };

  const cell: TeamCell | undefined = active ? rows[active.row]?.cells[active.col] : undefined;
  const detail = active && cell ? `${rows[active.row].name} · ${longDate(cell.date)}: ${workText(cell)}` : '';
  const width = dates.length * STEP - GAP;
  const height = rows.length * STEP - GAP;
  const summary = rows.map((r) => `${r.name}: ${plural(r.totals.activeDays, 'active day')}, ${workText(r.totals)}`).join('. ');

  return (
    <section aria-labelledby="team-activity-heading" className="bg-surface border border-rule rounded-2xl px-5 py-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id="team-activity-heading" className="font-display text-lg font-semibold">
          Team activity
        </h2>
        <span className="text-sm text-ink-3">Tasks done, project updates and commits, day by day</span>
      </div>

      {load.length > 0 && (
        <div className="mt-3">
          <h3 className="sr-only">Open tasks by teammate</h3>
          <ul className="flex flex-wrap gap-2 text-xs">
            {load.map((p) => (
              <li key={p.name} className="rounded-full bg-sunken px-2.5 py-1 text-ink-2">
                <span className="font-medium text-ink">{p.name}</span> · {plural(p.open, 'open task')}
                {p.overdue > 0 && <span className="text-danger"> · {p.overdue} overdue</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {failed && !activity ? (
        <p className="mt-3 text-sm text-ink-3">Team activity could not be loaded. It will try again when you next save.</p>
      ) : (
        <>
          <div className="mt-4 flex">
            {/* Names stay put while the days scroll */}
            <div className="shrink-0 w-24 sm:w-32 pr-3 text-xs text-ink-2" style={{ paddingTop: DATE_ROW }} aria-hidden="true">
              {rows.map((r, i) => (
                <div
                  key={r.operativeId}
                  className={`truncate leading-none flex items-center ${active?.row === i ? 'text-ink font-medium' : ''}`}
                  style={{ height: CELL, marginBottom: i < rows.length - 1 ? GAP : 0 }}
                  title={r.name}
                >
                  {r.name}
                </div>
              ))}
            </div>

            <div ref={scroller} className="min-w-0 overflow-x-auto pb-1">
              <div className="relative text-[0.625rem] text-ink-3" style={{ width, height: DATE_ROW }} aria-hidden="true">
                {dates.map((d, i) =>
                  i % LABEL_EVERY === 0 && (dates.length - i >= 3 || i === 0) ? (
                    <span key={i} className="absolute top-0 whitespace-nowrap" style={{ left: i * STEP }}>
                      {shortDate(d)}
                    </span>
                  ) : null
                )}
              </div>
              <div
                ref={grid}
                tabIndex={0}
                role="group"
                aria-roledescription="team activity heatmap"
                aria-label={`${summary}. Use the arrow keys to read each day.`}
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
                  if (pinned && same(spot, active)) {
                    setPinned(false);
                    setActive(null);
                  } else {
                    setActive(spot);
                    setPinned(true);
                  }
                }}
                className="grid cursor-pointer rounded-[3px] outline-offset-2"
                style={{
                  width,
                  height,
                  gridTemplateColumns: `repeat(${dates.length}, ${CELL}px)`,
                  gridAutoRows: `${CELL}px`,
                  gap: GAP,
                }}
              >
                {rows.flatMap((r, ri) =>
                  r.cells.map((c, ci) => (
                    <span
                      key={`${r.operativeId}-${ci}`}
                      className={`rounded-[2px] ${LEVEL_CLASS[heatLevel(c.score)]} ${
                        active?.row === ri && active.col === ci ? 'ring-2 ring-ink ring-offset-1 ring-offset-surface' : ''
                      }`}
                    />
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Its room is kept while loading, so the page below does not move under someone's finger */}
          <div className={`mt-4 rounded-xl border border-rule px-4 py-3 ${activity ? '' : 'invisible'}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">Day summary</h3>
              <div className="flex items-center gap-2">
                <label className="sr-only" htmlFor="summary-day">
                  Day
                </label>
                <Menu
                  id="summary-day"
                  label="Day"
                  value={String(summaryDay)}
                  onChange={(v) => setSummaryDay(Number(v) as 0 | 1)}
                  options={[{ value: '0', label: 'Today' }, { value: '1', label: 'Yesterday' }]}
                  className="w-auto py-1"
                />
                <button
                  type="button"
                  className="btn btn-secondary text-sm py-1.5"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(daySummary.text);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 2000);
                    } catch {
                      /* the text stays selectable below */
                    }
                  }}
                >
                  <Copy className="w-4 h-4" />
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
            <pre className="mt-2 whitespace-pre-wrap break-words font-sans text-sm text-ink-2">{daySummary.text}</pre>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-ink-3">
            <p className="min-h-4 text-ink-2" aria-live="polite">
              {detail || (activity ? 'Point at or tap a square to see that day.' : 'Loading…')}
            </p>
            <span className="flex items-center gap-1" aria-hidden="true">
              <span className="mr-1">Less</span>
              {LEVEL_CLASS.map((c) => (
                <span key={c} className={`w-[10px] h-[10px] rounded-[2px] ${c}`} />
              ))}
              <span className="ml-1">More</span>
            </span>
          </div>
        </>
      )}
    </section>
  );
};
