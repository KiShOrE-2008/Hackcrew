import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ProfileHackathon } from '@/lib/types';
import { buildHeatmap, heatLevel, type HeatDay } from '@/lib/heatmap';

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
  // Name used in the summary sentence, e.g. "You" or the person's first name
  subject: string;
}

interface Spot {
  week: number;
  day: number;
}

const fullDate = (d: Date) => d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });

const describe = (day: HeatDay) =>
  `${day.count === 0 ? 'No hackathons' : `${day.count} ${day.count === 1 ? 'hackathon' : 'hackathons'}`} on ${fullDate(day.date)}`;

export const ActivityHeatmap: React.FC<Props> = ({ hackathons, subject }) => {
  // Captured once per mount so renders stay pure
  const [today] = useState(() => new Date());
  const { weeks, activeDays, busiest } = useMemo(() => buildHeatmap(hackathons, today), [hackathons, today]);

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
  }, [cell]);

  // The latest day that has happened, where the arrow keys start
  const lastSpot = useMemo<Spot>(() => {
    const week = weeks.length - 1;
    let day = weeks[week].length - 1;
    while (day >= 0 && weeks[week][day].future) day--;
    return day >= 0 ? { week, day } : { week: week - 1, day: 6 };
  }, [weeks]);

  // A month label sits above the first week that starts in that month, unless the next label is too close
  // (which happens to the part-month at the start) or it would run past the end of the grid
  const monthLabels = useMemo(() => {
    const starts = weeks
      .map((week, i) => ({ i, month: week[0].date.getMonth() }))
      .filter(({ i, month }) => i === 0 || weeks[i - 1][0].date.getMonth() !== month)
      .map(({ i }) => i);
    return starts
      .filter((i, n) => (starts[n + 1] ?? weeks.length) - i >= MONTH_LABEL_WEEKS)
      .map((i) => ({ i, label: weeks[i][0].date.toLocaleDateString('en-US', { month: 'short' }) }));
  }, [weeks]);

  const summary =
    activeDays === 0
      ? `${subject} had no hackathons running in the last year.`
      : `${subject} took part in hackathons on ${activeDays} ${activeDays === 1 ? 'day' : 'days'} in the last year${
          busiest && busiest.count > 1 ? `, with up to ${busiest.count} at once` : ''
        }.`;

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
      if (!grid.current?.contains(e.target as Node)) {
        setPinned(false);
        setActive(null);
      }
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [pinned]);

  /** The square under a point, or null for days still to come */
  const spotAt = (clientX: number, clientY: number): Spot | null => {
    const g = grid.current!.getBoundingClientRect();
    const week = Math.min(weeks.length - 1, Math.max(0, Math.floor((clientX - g.left) / step)));
    const day = Math.min(6, Math.max(0, Math.floor((clientY - g.top) / step)));
    return weeks[week][day].future ? null : { week, day };
  };

  const same = (a: Spot | null, b: Spot | null) => a?.week === b?.week && a?.day === b?.day;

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
    else if (e.key === 'Home') next = { week: 0, day: 0 };
    else if (e.key === 'End') next = lastSpot;
    if (!next) return;
    e.preventDefault();
    // Up and down step into the week before or after at the ends of a column
    if (next.day < 0) next = { week: next.week - 1, day: 6 };
    if (next.day > 6) next = { week: next.week + 1, day: 0 };
    if (next.week < 0) next = { week: 0, day: 0 };
    if (next.week > lastSpot.week || (next.week === lastSpot.week && next.day > lastSpot.day)) next = lastSpot;
    setActive(next);
    setPinned(true);
    reveal(next);
  };

  const gridWidth = weeks.length * step - GAP;
  const gridHeight = 7 * step - GAP;

  return (
    <div ref={wrapper} className="relative">
      <p className="text-sm text-ink-2">{summary}</p>

      <div className="mt-3 flex justify-center">
        {/* Weekday labels stay put while the squares scroll */}
        <div
          className="shrink-0 grid text-[0.625rem] leading-none text-ink-3"
          style={{ width: LABEL_COLUMN, paddingTop: MONTH_ROW, gridTemplateRows: `repeat(7, ${cell}px)`, rowGap: GAP }}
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
            className="grid cursor-pointer rounded-[3px] outline-offset-4"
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
              week.map((day, d) => (
                <span
                  key={day.date.toISOString()}
                  className={`rounded-[2px] ${day.future ? 'bg-transparent' : LEVEL_CLASS[heatLevel(day.count)]} ${
                    active?.week === w && active.day === d ? 'ring-2 ring-ink ring-offset-1 ring-offset-surface' : ''
                  }`}
                />
              ))
            )}
          </div>
        </div>
      </div>

      {/* Read out as the arrow keys move */}
      <p className="sr-only" aria-live="polite">
        {pinned && activeDay ? `${describe(activeDay)}${activeDay.titles.length ? `: ${activeDay.titles.join(', ')}` : ''}` : ''}
      </p>

      {activeDay && (
        <div
          ref={tip}
          className="pointer-events-none absolute z-10 w-max max-w-64 bg-ink text-paper text-xs rounded-lg px-2.5 py-1.5 shadow-lg"
          style={tipPos ? { left: tipPos.left, top: tipPos.top } : { left: 0, top: 0, visibility: 'hidden' }}
          aria-hidden="true"
        >
          <p className="font-semibold">{describe(activeDay)}</p>
          {activeDay.titles.slice(0, 4).map((t) => (
            <p key={t} className="truncate opacity-80">
              {t}
            </p>
          ))}
          {activeDay.titles.length > 4 && <p className="opacity-80">and {activeDay.titles.length - 4} more</p>}
        </div>
      )}

      <div className="mt-2 flex items-center justify-end gap-1 text-xs text-ink-3" aria-hidden="true">
        <span className="mr-1">Less</span>
        {LEVEL_CLASS.map((c) => (
          <span key={c} className={`w-[10px] h-[10px] rounded-[2px] ${c}`} />
        ))}
        <span className="ml-1">More</span>
      </div>
    </div>
  );
};
