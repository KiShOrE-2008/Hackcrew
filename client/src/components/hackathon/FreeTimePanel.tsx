import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarClock } from 'lucide-react';
import { api } from '@/lib/api';
import { covers, describeTime, minutesOf, setFree, sharedTimes } from '@/lib/freeTime';
import { FreeRange, HackathonView, TeammateHours } from '@/lib/types';

interface Props {
  hackathon: HackathonView;
  onToast: (title: string, message: string, type?: 'success' | 'alert' | 'info') => void;
}

const DAYS = 14;
const SHOWN = 3;

/** An hour of a day, as minutes since 1970. By the clock, so days when it changes still line up */
const hourOf = (day: Date, hour: number) => minutesOf(new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour));
const hourLabel = (hour: number) => new Date(2026, 0, 1, hour).toLocaleTimeString('en-US', { hour: 'numeric' });

/** Everyone marks the hours they can work; the best times for the whole team are worked out from them */
export const FreeTimePanel: React.FC<Props> = ({ hackathon, onToast }) => {
  const [people, setPeople] = useState<TeammateHours[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState(false);
  const [dayIndex, setDayIndex] = useState(0);
  const [today] = useState(() => new Date());
  const now = minutesOf(today);
  // Changes are sent one at a time; the last one made is the one that stays
  const saving = useRef(false);
  const waiting = useRef<FreeRange[] | null>(null);
  const teamSize = hackathon.operatives.length;

  useEffect(() => {
    let live = true;
    api
      .teamHours(hackathon.id)
      .then((p) => live && setPeople(p))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [hackathon.id, teamSize]);

  const mine = people?.find((p) => p.isMe)?.ranges ?? [];
  const days = useMemo(
    () => Array.from({ length: DAYS }, (_, i) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + i)),
    [today]
  );
  const best = useMemo(() => (people ? sharedTimes(people, now).slice(0, SHOWN) : []), [people, now]);

  const change = async (ranges: FreeRange[]) => {
    setPeople((list) => list && list.map((p) => (p.isMe ? { ...p, ranges } : p)));
    waiting.current = ranges;
    if (saving.current) return;
    saving.current = true;
    try {
      while (waiting.current) {
        const next: FreeRange[] = waiting.current;
        waiting.current = null;
        const saved = await api.saveMyHours(hackathon.id, next);
        // Teammates' newest hours, unless more of mine are waiting to be sent
        if (!waiting.current) setPeople(saved);
      }
    } catch (err) {
      waiting.current = null;
      onToast('Your hours were not saved', err instanceof Error ? err.message : 'Please try again.', 'alert');
      api.teamHours(hackathon.id).then(setPeople).catch(() => undefined);
    } finally {
      saving.current = false;
    }
  };

  if (failed) return null;
  if (!people) {
    // As tall as the panel without any hours, so the page below does not jump under someone's finger
    return (
      <section aria-labelledby="free-heading" aria-busy="true" className="bg-surface border border-rule rounded-2xl px-5 py-5">
        <div className="flex min-h-8.5 items-center">
          <h2 id="free-heading" className="font-display text-lg font-semibold">
            When are we free?
          </h2>
        </div>
        <div className="mt-3 h-10" />
      </section>
    );
  }
  const answered = people.filter((p) => p.ranges?.some(([, end]) => end > now));
  const missing = people.filter((p) => !answered.includes(p));
  const everyone = (names: string[]) => names.length === people.length;
  const day = days[dayIndex];
  const mark = (from: number, to: number, free: boolean) => {
    let next = mine;
    for (let h = from; h < to; h++) if (hourOf(day, h + 1) > now) next = setFree(next, hourOf(day, h), hourOf(day, h + 1), free);
    void change(next);
  };
  /** This day's hours on every later day shown, for people whose days are alike */
  const copyToAll = () => {
    let next = mine;
    for (const other of days.slice(dayIndex + 1)) {
      for (let h = 0; h < 24; h++) {
        next = setFree(next, hourOf(other, h), hourOf(other, h + 1), covers(mine, hourOf(day, h), hourOf(day, h + 1)));
      }
    }
    void change(next);
  };

  return (
    <section aria-labelledby="free-heading" className="bg-surface border border-rule rounded-2xl px-5 py-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="free-heading" className="font-display text-lg font-semibold">
          When are we free?
        </h2>
        <button type="button" onClick={() => setEditing((e) => !e)} aria-expanded={editing} className={`btn text-sm py-1.5 ${editing ? 'btn-primary' : 'btn-secondary'}`}>
          {editing ? 'Done' : mine.length ? 'Change my hours' : 'Mark my hours'}
        </button>
      </div>

      {best.length > 0 ? (
        <ul className="mt-3 space-y-2">
          {best.map((t) => (
            <li key={`${t.start}-${t.names.join()}`} className={`rounded-xl px-4 py-3 ${everyone(t.names) ? 'bg-ok-soft' : 'bg-sunken'}`}>
              <p className="font-medium tabular-nums">{describeTime(t)}</p>
              <p className={`text-sm ${everyone(t.names) ? 'text-ok font-medium' : 'text-ink-2'}`}>
                {everyone(t.names) ? 'Everyone is free' : `${t.names.length} of ${people.length}: ${t.names.join(', ')}`}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <div className="mt-3 flex gap-3">
          <span className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 bg-sunken text-ink-3" aria-hidden="true">
            <CalendarClock className="w-5 h-5" />
          </span>
          <p className="text-sm text-ink-3">
            {people.length < 2
              ? 'Mark your hours now. Once teammates join and mark theirs, the times you share show here.'
              : answered.length < 2
                ? 'Each of you marks the hours you can work, and the times you share show here.'
                : 'No hour works for two of you yet. Try marking a few more.'}
          </p>
        </div>
      )}
      {people.length > 1 && missing.length > 0 && (
        <p className="mt-3 text-sm text-ink-3">Not marked yet: {missing.map((p) => (p.isMe ? 'you' : p.name)).join(', ')}</p>
      )}

      {editing && (
        <div className="mt-4 border-t border-rule pt-4">
          <div role="group" aria-label="Day" className="flex gap-1 overflow-x-auto pb-2">
            {days.map((d, i) => {
              const some = mine.some(([start, end]) => start < hourOf(d, 24) && end > hourOf(d, 0));
              return (
                <button
                  key={i}
                  type="button"
                  aria-pressed={i === dayIndex}
                  onClick={() => setDayIndex(i)}
                  className={`tap relative shrink-0 rounded-lg px-3 py-1.5 text-center text-sm cursor-pointer ${i === dayIndex ? 'bg-ink text-paper' : 'text-ink-2 hover:bg-sunken'}`}
                >
                  <span className="block text-xs">{i === 0 ? 'Today' : d.toLocaleDateString('en-US', { weekday: 'short' })}</span>
                  <span className="block font-medium tabular-nums">{d.getDate()}</span>
                  {some && <span className="absolute right-1.5 top-1.5 w-1.5 h-1.5 rounded-full bg-ok" />}
                  {some && <span className="sr-only">, hours marked</span>}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-sm text-ink-2">
            Tap the hours you can work on {day.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}, in your own
            time.
          </p>
          <div role="group" aria-label="Hours" className="mt-3 grid grid-cols-4 sm:grid-cols-6 xl:grid-cols-8 gap-1.5">
            {Array.from({ length: 24 }, (_, h) => {
              const start = hourOf(day, h);
              const end = hourOf(day, h + 1);
              const on = covers(mine, start, end);
              const others = people.filter((p) => !p.isMe && p.ranges && covers(p.ranges, start, end));
              return (
                <button
                  key={h}
                  type="button"
                  aria-pressed={on}
                  // Over, or an hour the clocks skip
                  disabled={end <= now || end <= start}
                  onClick={() => mark(h, h + 1, !on)}
                  title={others.length ? `Also free: ${others.map((p) => p.name).join(', ')}` : undefined}
                  className={`tap h-11 rounded-lg border text-sm leading-tight cursor-pointer disabled:opacity-40 disabled:cursor-default ${
                    on ? 'bg-accent text-accent-ink border-accent font-medium' : 'border-rule hover:bg-sunken'
                  }`}
                >
                  {hourLabel(h)}
                  {others.length > 0 && (
                    <span className={`block text-xs font-normal ${on ? '' : 'text-ink-2'}`}>
                      +{others.length}
                      <span className="sr-only"> {others.length === 1 ? 'teammate' : 'teammates'} free</span>
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={() => mark(9, 18, true)} className="btn btn-secondary text-sm py-1.5">
              9 AM to 6 PM
            </button>
            <button type="button" onClick={() => mark(18, 24, true)} className="btn btn-secondary text-sm py-1.5">
              Evening
            </button>
            <button type="button" onClick={() => mark(0, 24, false)} className="btn btn-ghost text-sm py-1.5">
              Clear this day
            </button>
            {dayIndex < DAYS - 1 && (
              <button type="button" onClick={copyToAll} className="btn btn-ghost text-sm py-1.5">
                Same on later days
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
