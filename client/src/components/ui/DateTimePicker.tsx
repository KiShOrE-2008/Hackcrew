import React, { useId, useRef, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { useCoarsePointer } from '@/lib/useCoarsePointer';
import { toDateTimeLocal } from '@/lib/utils';
import { Popover } from './Popover';

interface DateTimePickerProps {
  id: string;
  label: string;
  // "2027-01-02T23:00" in local time, as a datetime-local input holds it; "" for none
  value: string;
  onChange: (value: string) => void;
  // The event's submission deadline, marked in the calendar
  deadline?: string | null;
  className?: string;
  // A day with no time: the value is "2027-01-02"
  dateOnly?: boolean;
  describedBy?: string;
}

// The end of the day, until a time is chosen
const DEFAULT_TIME = '23:59';
const TIMES = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);
const SHORTCUTS = [
  { label: 'Today', days: 0 },
  { label: 'Tomorrow', days: 1 },
  { label: 'In 3 days', days: 3 },
  { label: 'Next week', days: 7 },
];

const dayKey = (d: Date) => toDateTimeLocal(d.toISOString()).slice(0, 10);
const fromKey = (key: string) => new Date(`${key}T12:00`);
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12);
const addMonths = (d: Date, n: number) => {
  const last = new Date(d.getFullYear(), d.getMonth() + n + 1, 0).getDate();
  return new Date(d.getFullYear(), d.getMonth() + n, Math.min(d.getDate(), last), 12);
};
const timeText = (time: string) => new Date(`2000-01-01T${time}`).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const shownText = (value: string) => {
  const d = value.length > 10 ? new Date(value) : fromKey(value);
  const year = d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric';
  const date = d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year });
  return value.length > 10 ? `${date} · ${timeText(value.slice(11, 16))}` : date;
};
const chip = 'rounded-lg px-2 py-1 text-xs tabular-nums cursor-pointer transition-colors';

/** A date and time in the app's own look; on touch screens, the phone's own picker */
export const DateTimePicker: React.FC<DateTimePickerProps> = ({ id, label, value, onChange, deadline, className = '', dateOnly = false, describedBy }) => {
  const touch = useCoarsePointer();
  const popup = useId();
  const button = useRef<HTMLButtonElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const times = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  // The day the arrow keys are on; its month is the one shown
  const [cursor, setCursor] = useState(() => new Date());

  if (touch) {
    return (
      <input
        id={id}
        type={dateOnly ? 'date' : 'datetime-local'}
        aria-label={label}
        aria-describedby={describedBy}
        title={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`field tabular-nums ${className}`}
      />
    );
  }

  const day = value.slice(0, 10);
  const time = value.slice(11, 16) || DEFAULT_TIME;
  const today = dayKey(new Date());
  const due = deadline ? dayKey(new Date(deadline)) : null;
  const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1, 12);
  // Weeks start on Monday
  const start = addDays(first, -((first.getDay() + 6) % 7));
  const inMonth = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate();
  const weeks = Math.ceil((((first.getDay() + 6) % 7) + inMonth) / 7);
  const days = Array.from({ length: weeks * 7 }, (_, i) => addDays(start, i));

  const onOpen = (isOpen: boolean) => {
    setOpen(isOpen);
    if (!isOpen) return;
    setCursor(value ? fromKey(day) : new Date());
    requestAnimationFrame(() => {
      grid.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
      // Scrolls only the list of times, to the chosen one
      const box = times.current;
      const at = box?.querySelector<HTMLElement>(`[data-time="${time.slice(0, 2)}:00"]`);
      if (box && at) box.scrollTop = at.offsetTop - box.offsetTop;
    });
  };

  const choose = (next: Date) => {
    setCursor(next);
    onChange(dateOnly ? dayKey(next) : `${dayKey(next)}T${time}`);
  };
  const chooseTime = (next: string) => onChange(`${day || today}T${next}`);

  const close = () => {
    document.getElementById(popup)?.hidePopover();
    button.current?.focus();
  };

  const onGridKey = (e: React.KeyboardEvent) => {
    const step: Record<string, () => Date> = {
      ArrowLeft: () => addDays(cursor, -1),
      ArrowRight: () => addDays(cursor, 1),
      ArrowUp: () => addDays(cursor, -7),
      ArrowDown: () => addDays(cursor, 7),
      PageUp: () => addMonths(cursor, -1),
      PageDown: () => addMonths(cursor, 1),
    };
    if (!step[e.key]) return;
    e.preventDefault();
    const next = step[e.key]();
    setCursor(next);
    requestAnimationFrame(() => grid.current?.querySelector<HTMLElement>(`[data-day="${dayKey(next)}"]`)?.focus());
  };

  return (
    <>
      <button
        ref={button}
        id={id}
        type="button"
        popoverTarget={popup}
        value={value}
        aria-haspopup="dialog"
        aria-describedby={describedBy}
        aria-expanded={open}
        aria-label={`${label}: ${value ? shownText(value) : 'not set'}`}
        className={`field inline-flex items-center gap-2 cursor-pointer hover:bg-sunken tabular-nums ${value ? '' : 'text-ink-3'} ${className}`}
      >
        <CalendarDays className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="truncate">{value ? shownText(value) : 'Add date'}</span>
      </button>
      <Popover id={popup} anchor={button} onOpenChange={onOpen} role="dialog" aria-label={label} className="w-[19rem] p-3">
        {open && (
          <>
            <div className="flex flex-wrap gap-1">
              {SHORTCUTS.map((s) => (
                <button key={s.label} type="button" onClick={() => choose(addDays(new Date(), s.days))} className={`${chip} border border-rule text-ink-2 hover:bg-sunken`}>
                  {s.label}
                </button>
              ))}
            </div>

            <div className="mt-3 flex items-center justify-between">
              <button type="button" onClick={() => setCursor(addMonths(cursor, -1))} className="icon-btn h-8 w-8" aria-label="Previous month">
                <ChevronLeft className="h-4 w-4" />
              </button>
              <p aria-live="polite" className="font-display text-sm font-semibold">
                {cursor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
              </p>
              <button type="button" onClick={() => setCursor(addMonths(cursor, 1))} className="icon-btn h-8 w-8" aria-label="Next month">
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <div aria-hidden="true" className="mt-1 grid grid-cols-7 text-center text-xs text-ink-3">
              {days.slice(0, 7).map((d) => (
                <span key={d.getDay()} className="py-1">
                  {d.toLocaleDateString(undefined, { weekday: 'narrow' })}
                </span>
              ))}
            </div>
            <div ref={grid} onKeyDown={onGridKey} className="grid grid-cols-7 gap-0.5">
              {days.map((d) => {
                const key = dayKey(d);
                const picked = key === day;
                return (
                  <button
                    key={key}
                    type="button"
                    data-day={key}
                    tabIndex={key === dayKey(cursor) ? 0 : -1}
                    aria-pressed={picked}
                    aria-label={`${d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}${key === due ? ', submission deadline' : ''}`}
                    onClick={() => choose(d)}
                    className={`h-9 rounded-lg text-sm tabular-nums cursor-pointer transition-colors ${
                      picked
                        ? 'bg-accent text-accent-ink font-semibold'
                        : key === today
                          ? 'bg-highlight text-highlight-ink font-semibold'
                          : `hover:bg-sunken ${d.getMonth() === cursor.getMonth() ? 'text-ink' : 'text-ink-3'}`
                    } ${key === due ? 'ring-2 ring-inset ring-danger' : ''}`}
                  >
                    {d.getDate()}
                  </button>
                );
              })}
            </div>
            {due && (
              <p className="mt-2 flex items-center gap-1.5 text-xs text-ink-3">
                <span className="h-3 w-3 rounded ring-2 ring-inset ring-danger" aria-hidden="true" /> Submission deadline
              </p>
            )}

            {!dateOnly && (
              <div className="mt-3 border-t border-rule pt-3">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor={`${popup}-time`} className="text-xs font-medium text-ink-2">
                    Time
                  </label>
                  <input
                    id={`${popup}-time`}
                    type="time"
                    value={value ? time : ''}
                    onChange={(e) => e.target.value && chooseTime(e.target.value)}
                    // Enter would otherwise send the form around the picker
                    onKeyDown={(e) => {
                      if (e.key !== 'Enter') return;
                      e.preventDefault();
                      close();
                    }}
                    className="field w-auto py-1 tabular-nums"
                  />
                </div>
                <div ref={times} className="mt-2 grid max-h-24 grid-cols-4 gap-1 overflow-y-auto">
                  {TIMES.map((t) => (
                    <button
                      key={t}
                      type="button"
                      data-time={t}
                      aria-pressed={Boolean(value) && t === time}
                      onClick={() => chooseTime(t)}
                      className={`${chip} ${value && t === time ? 'bg-accent text-accent-ink' : 'text-ink-2 hover:bg-sunken'}`}
                    >
                      {timeText(t)}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-3 flex justify-between">
              <button type="button" onClick={() => onChange('')} disabled={!value} className="btn btn-ghost py-1">
                Clear
              </button>
              <button type="button" onClick={close} className="btn btn-primary py-1">
                Done
              </button>
            </div>
          </>
        )}
      </Popover>
    </>
  );
};
