import React, { useEffect, useMemo, useState } from 'react';
import { AiNote } from '@/components/AiNote';
import { useAi } from '@/lib/useAi';
import { api } from '@/lib/api';
import { problemStatementOf } from '@/lib/hackathon';
import { ListChecks } from 'lucide-react';
import { HackathonView } from '@/lib/types';
import { dueAt, positionIn, starterTasks, type StarterTask } from '@/lib/starterTasks';

interface Props {
  hackathon: HackathonView;
  onAdd: (tasks: (StarterTask & { dueDate: string | null })[]) => Promise<boolean>;
}

/** Suggested first tasks to tick and add in one go; worked out from the track and problem statement with plain rules, or by AI when asked */
export const StarterTasks: React.FC<Props> = ({ hackathon, onAdd }) => {
  const [open, setOpen] = useState(hackathon.tasks.length === 0);
  const suggestions = useMemo(
    () =>
      starterTasks({
        domain: hackathon.domain,
        problemStatement: hackathon.problemStatement,
        existing: hackathon.tasks.map((t) => t.title),
      }),
    [hackathon.domain, hackathon.problemStatement, hackathon.tasks]
  );
  const [source, setSource] = useState<'suggested' | 'past'>('suggested');
  // Your other hackathons with tasks, to copy a task list from
  const [past, setPast] = useState<HackathonView[] | null>(null);
  const [pastId, setPastId] = useState('');
  useEffect(() => {
    if (!open || past) return;
    api
      .listHackathons()
      .then((list) => setPast(list.filter((h) => h.id !== hackathon.id && h.tasks.length > 0)))
      .catch(() => setPast([]));
  }, [open, past, hackathon.id]);
  const from = past?.find((h) => h.id === pastId) ?? past?.[0];
  const copied: StarterTask[] = useMemo(() => {
    if (!from) return [];
    const have = new Set(hackathon.tasks.map((t) => t.title.trim().toLowerCase()));
    return from.tasks
      .filter((t) => !have.has(t.title.trim().toLowerCase()))
      .map((t) => ({ title: t.title, weight: t.weight, reason: `From ${from.title}`, at: positionIn(from.kickoffDate, from.submissionDeadline, t.dueDate) }));
  }, [from, hackathon.tasks]);
  // Suggestions from AI take the place of the plain ones once asked for
  const { status, refresh } = useAi(open);
  const [aiTasks, setAiTasks] = useState<StarterTask[] | null>(null);
  const [asking, setAsking] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const askAi = async () => {
    setAsking(true);
    setAiError(null);
    try {
      setAiTasks(await api.aiTasks(hackathon.id));
      setSkipped(new Set());
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'That did not work. Try again.');
    }
    setAsking(false);
    refresh();
  };
  const shown = source === 'past' ? copied : (aiTasks ?? suggestions);

  // What was unticked, so tasks start ticked whenever their list arrives
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  // Switching between the lists ticks everything again
  const switchTo = (next: 'suggested' | 'past') => {
    setSource(next);
    setSkipped(new Set());
  };

  if (!suggestions.length && !open) return null;
  if (!open) {
    return (
      <div className="px-5 py-3 border-b border-rule">
        <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 text-sm text-accent hover:underline">
          <ListChecks className="w-4 h-4" aria-hidden="true" />
          Suggest or copy tasks
        </button>
      </div>
    );
  }

  const chosen = shown.filter((s) => !skipped.has(s.title));
  const add = async () => {
    setBusy(true);
    const ok = await onAdd(chosen.map((s) => ({ ...s, dueDate: dueAt(hackathon.kickoffDate, hackathon.submissionDeadline, s.at) })));
    setBusy(false);
    if (ok) setOpen(false);
  };

  return (
    <div className="px-5 py-4 border-b border-rule bg-sunken/50">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold">{source === 'past' ? 'Copy tasks' : 'Suggested tasks'}</h3>
        <div role="tablist" aria-label="Where the tasks come from" className="flex gap-1 ml-auto">
          <button
            type="button"
            role="tab"
            aria-selected={source === 'suggested'}
            onClick={() => switchTo('suggested')}
            className={`tap px-2.5 h-8 rounded-lg text-xs ${source === 'suggested' ? 'bg-surface border border-rule font-medium' : 'text-ink-2'}`}
          >
            Suggested
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={source === 'past'}
            onClick={() => switchTo('past')}
            className={`tap px-2.5 h-8 rounded-lg text-xs ${source === 'past' ? 'bg-surface border border-rule font-medium' : 'text-ink-2'}`}
          >
            From a past hackathon
          </button>
        </div>
      </div>
      {source === 'past' ? (
        past === null ? (
          <p className="mt-2 text-xs text-ink-3">Loading your hackathons…</p>
        ) : past.length === 0 ? (
          <p className="mt-2 text-xs text-ink-3">None of your other hackathons has tasks to copy yet.</p>
        ) : (
          <div className="mt-2">
            <label htmlFor="copy-from" className="field-label">
              Copy from
            </label>
            <select
              id="copy-from"
              value={from?.id ?? ''}
              onChange={(e) => {
                setPastId(e.target.value);
                setSkipped(new Set());
              }}
              className="field"
            >
              {past.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.title} ({h.tasks.length} tasks)
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-ink-3">Copied unticked and unassigned, with due dates moved to this hackathon's timeline.</p>
          </div>
        )
      ) : (
        <>
          <p className="mt-1 text-xs text-ink-3">
            {aiTasks ? 'Suggested by AI from your problem statement.' : 'From your track and problem statement.'} Untick what you
            don't need; due dates are spread from kickoff to the deadline.
            {aiTasks && (
              <>
                {' '}
                <button
                  type="button"
                  onClick={() => {
                    setAiTasks(null);
                    setSkipped(new Set());
                  }}
                  className="tap-area text-accent hover:underline"
                >
                  Back to the basic list
                </button>
              </>
            )}
          </p>
          {problemStatementOf(hackathon).length >= 40 && (
            <div className="mt-3">
              <AiNote
                status={status}
                label={aiTasks ? 'Suggest again' : 'Suggest with AI'}
                sends="the hackathon's name, track, problem statement and task titles"
                busy={asking}
                error={aiError}
                onAsk={askAi}
              />
            </div>
          )}
        </>
      )}
      <ul className="mt-3 space-y-1.5">
        {shown.map((s) => (
          <li key={s.title}>
            <label className="flex items-start gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                className="tap mt-0.5 w-4 h-4"
                checked={!skipped.has(s.title)}
                onChange={(e) =>
                  setSkipped((prev) => {
                    const next = new Set(prev);
                    if (e.target.checked) next.delete(s.title);
                    else next.add(s.title);
                    return next;
                  })
                }
              />
              <span className="min-w-0">
                {s.title} <span className="text-xs text-ink-3">· {s.reason}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={add} disabled={busy || chosen.length === 0} className="btn btn-primary text-sm py-1.5">
          {busy ? 'Adding…' : `Add ${chosen.length} ${chosen.length === 1 ? 'task' : 'tasks'}`}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="btn btn-ghost text-sm py-1.5">
          Not now
        </button>
      </div>
    </div>
  );
};
