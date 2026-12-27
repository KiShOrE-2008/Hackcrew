import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Circle, Maximize2, X } from 'lucide-react';
import { HackathonView } from '@/lib/types';
import { SUBMISSION_FIELDS, countdownTarget } from '@/lib/hackathon';

const pad = (n: number) => String(n).padStart(2, '0');

interface Props {
  hackathon: HackathonView;
  onClose: () => void;
}

/** A full-screen clock and checklist for the last stretch, to keep on a second screen or the team's TV */
export const PitchCountdown: React.FC<Props> = ({ hackathon, onClose }) => {
  const [now, setNow] = useState(() => new Date());
  const close = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Focus starts on Close and comes back to the page's button afterwards; Escape closes
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    close.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.fullscreenElement) onClose();
    };
    // On window, where Android's back button sends its Escape (lib/native.ts)
    window.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
      before?.focus();
    };
  }, [onClose]);

  const target = countdownTarget(hackathon, now);
  const left = target ? Math.max(0, target.at.getTime() - now.getTime()) : 0;
  const days = Math.floor(left / 86_400_000);
  const hours = Math.floor(left / 3_600_000) % 24;
  const minutes = Math.floor(left / 60_000) % 60;
  const seconds = Math.floor(left / 1000) % 60;
  const urgent = target !== null && left < 60 * 60 * 1000;
  const open = hackathon.tasks.filter((t) => !t.completed);

  return (
    <div
      ref={dialog}
      role="dialog"
      aria-modal="true"
      aria-labelledby="countdown-title"
      className="fixed inset-0 z-50 overflow-y-auto bg-paper text-ink"
    >
      <div className="mx-auto flex min-h-full max-w-4xl flex-col px-5 py-6 sm:px-8">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm text-ink-3">Team {hackathon.teamName}</p>
            <h2 id="countdown-title" className="font-display text-xl sm:text-2xl font-semibold truncate">
              {hackathon.title}
            </h2>
          </div>
          <div className="flex shrink-0 gap-2">
            {typeof document.documentElement.requestFullscreen === 'function' && (
              <button
                type="button"
                className="icon-btn"
                aria-label="Full screen"
                title="Full screen"
                onClick={() => void dialog.current?.requestFullscreen().catch(() => undefined)}
              >
                <Maximize2 className="w-5 h-5" />
              </button>
            )}
            <button ref={close} type="button" className="icon-btn" aria-label="Close the countdown" title="Close (Esc)" onClick={onClose}>
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex flex-1 flex-col items-center justify-center py-10 text-center">
          {target ? (
            <>
              <p
                className={`font-display font-semibold tabular-nums leading-none tracking-tight text-[clamp(3rem,15vw,9rem)] ${urgent ? 'text-danger' : ''}`}
                aria-hidden="true"
              >
                {days > 0 && <span>{days}d </span>}
                {pad(hours)}:{pad(minutes)}:{pad(seconds)}
              </p>
              <p className="mt-3 text-lg text-ink-2">{target.label}</p>
              <p className="sr-only" aria-live="polite">
                {/* Read out once a minute, not every second */}
                {`${days ? `${days} days, ` : ''}${hours} hours and ${minutes} minutes ${target.label}`}
              </p>
              <p className="mt-1 text-sm text-ink-3">
                {target.at.toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
              </p>
            </>
          ) : (
            <p className="font-display text-3xl font-semibold">Time's up. Good luck with the results!</p>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <section aria-labelledby="countdown-links" className="rounded-2xl border border-rule bg-surface px-5 py-4">
            <h3 id="countdown-links" className="font-semibold">
              Submission
            </h3>
            <ul className="mt-2 space-y-1.5 text-sm">
              {SUBMISSION_FIELDS.map((f) => {
                const done = Boolean(hackathon.submission[f.key]);
                return (
                  <li key={f.key} className="flex items-center gap-2">
                    {done ? <CheckCircle2 className="w-4 h-4 text-ok" aria-hidden="true" /> : <Circle className="w-4 h-4 text-ink-3" aria-hidden="true" />}
                    <span className={done ? 'text-ink' : 'text-ink-2'}>{f.label}</span>
                    <span className="sr-only">{done ? ': added' : ': not added yet'}</span>
                  </li>
                );
              })}
            </ul>
          </section>
          <section aria-labelledby="countdown-tasks" className="rounded-2xl border border-rule bg-surface px-5 py-4">
            <h3 id="countdown-tasks" className="font-semibold">
              {open.length ? `${open.length} ${open.length === 1 ? 'task' : 'tasks'} left` : 'Every task is done'}
            </h3>
            {open.length > 0 && (
              <ul className="mt-2 space-y-1.5 text-sm text-ink-2">
                {open.slice(0, 6).map((t) => (
                  <li key={t.id} className="truncate">
                    {t.title}
                    {t.assigneeName && <span className="text-ink-3"> · {t.assigneeName}</span>}
                  </li>
                ))}
                {open.length > 6 && <li className="text-ink-3">and {open.length - 6} more</li>}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
