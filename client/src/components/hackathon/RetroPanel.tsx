import React, { useState } from 'react';
import { NotebookPen, Plus, X } from 'lucide-react';
import { HackathonRetro, JudgeScore } from '@/lib/types';

interface Props {
  retro: HackathonRetro;
  onSave: (retro: HackathonRetro) => Promise<boolean>;
}

/** The team's notes once a hackathon is over, kept for the next one. Only the team sees them */
export const RetroPanel: React.FC<Props> = ({ retro, onSave }) => {
  const scores = retro.scores ?? [];
  const empty = !retro.wentWell.trim() && !retro.change.trim() && !retro.judgeNotes?.trim() && scores.length === 0;
  const [draft, setDraft] = useState(retro);
  // Score rows as typed, so a half-typed number is not lost
  const [rows, setRows] = useState<{ criterion: string; score: string; outOf: string }[]>(() =>
    scores.map((s) => ({ criterion: s.criterion, score: String(s.score), outOf: String(s.outOf) }))
  );
  const parsedRows: JudgeScore[] = rows
    .map((r) => ({ criterion: r.criterion.trim(), score: Number(r.score), outOf: Number(r.outOf) || 10 }))
    .filter((r) => r.criterion && r.score >= 0 && r.score <= r.outOf && Number.isFinite(r.score));
  const badRows = rows.filter((r) => r.criterion.trim() || r.score).length - parsedRows.length;
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    if (badRows > 0) return;
    if (
      await onSave({
        wentWell: draft.wentWell.trim(),
        change: draft.change.trim(),
        judgeNotes: (draft.judgeNotes ?? '').trim(),
        scores: parsedRows.slice(0, 12),
      })
    )
      setEditing(false);
    setSaving(false);
  };

  return (
    <section aria-labelledby="retro-heading" className="bg-surface border border-rule rounded-2xl px-5 py-5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="retro-heading" className="font-display text-lg font-semibold">
          Lessons learned and judging
        </h2>
        {!editing && (
          <button
            onClick={() => {
              setDraft(retro);
              setRows(scores.map((s) => ({ criterion: s.criterion, score: String(s.score), outOf: String(s.outOf) })));
              setEditing(true);
            }}
            className="btn btn-ghost text-sm"
          >
            {empty ? 'Write notes' : 'Edit'}
          </button>
        )}
      </div>

      {!editing ? (
        empty ? (
          <div className="mt-3 flex gap-3">
            <span className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 bg-sunken text-ink-3" aria-hidden="true">
              <NotebookPen className="w-5 h-5" />
            </span>
            <p className="text-sm text-ink-3">
              While it's fresh: what worked, and what would you do differently next time? Only your team sees these notes.
            </p>
          </div>
        ) : (
          <dl className="mt-3 space-y-3 text-sm">
            {retro.wentWell && (
              <div>
                <dt className="font-medium text-ink">What went well</dt>
                <dd className="mt-0.5 text-ink-2 whitespace-pre-line">{retro.wentWell}</dd>
              </div>
            )}
            {retro.change && (
              <div>
                <dt className="font-medium text-ink">What to change next time</dt>
                <dd className="mt-0.5 text-ink-2 whitespace-pre-line">{retro.change}</dd>
              </div>
            )}
            {retro.judgeNotes && (
              <div>
                <dt className="font-medium text-ink">What the judges said</dt>
                <dd className="mt-0.5 text-ink-2 whitespace-pre-line">{retro.judgeNotes}</dd>
              </div>
            )}
            {scores.length > 0 && (
              <div>
                <dt className="font-medium text-ink">Judges' scores</dt>
                <dd className="mt-1">
                  <ul className="space-y-1.5">
                    {scores.map((s) => (
                      <li key={s.criterion} className="grid grid-cols-[minmax(0,8rem)_1fr_auto] items-center gap-3">
                        <span className="truncate text-ink-2">{s.criterion}</span>
                        <span className="h-2 rounded-full bg-sunken overflow-hidden" aria-hidden="true">
                          <span className="block h-full rounded-full bg-accent" style={{ width: `${(s.score / s.outOf) * 100}%` }} />
                        </span>
                        <span className="tabular-nums text-ink">
                          {s.score}/{s.outOf}
                        </span>
                      </li>
                    ))}
                  </ul>
                </dd>
              </div>
            )}
          </dl>
        )
      ) : (
        <form onSubmit={handleSubmit} className="mt-3 space-y-3">
          <div>
            <label htmlFor="retro-well" className="field-label">
              What went well
            </label>
            <textarea
              id="retro-well"
              rows={3}
              maxLength={3000}
              value={draft.wentWell}
              onChange={(e) => setDraft({ ...draft, wentWell: e.target.value })}
              placeholder="Splitting the backend early, the live demo"
              className="field resize-y"
            />
          </div>
          <div>
            <label htmlFor="retro-change" className="field-label">
              What to change next time
            </label>
            <textarea
              id="retro-change"
              rows={3}
              maxLength={3000}
              value={draft.change}
              onChange={(e) => setDraft({ ...draft, change: e.target.value })}
              placeholder="Record the video a day before the deadline"
              className="field resize-y"
            />
          </div>
          <div>
            <label htmlFor="retro-judges" className="field-label">
              What the judges said
            </label>
            <textarea
              id="retro-judges"
              rows={3}
              maxLength={3000}
              value={draft.judgeNotes ?? ''}
              onChange={(e) => setDraft({ ...draft, judgeNotes: e.target.value })}
              placeholder="Loved the demo, wanted a clearer business model"
              className="field resize-y"
            />
          </div>
          <fieldset>
            <legend className="field-label">Judges' scores (optional)</legend>
            <ul className="space-y-2">
              {rows.map((r, i) => (
                <li key={i} className="flex flex-wrap items-center gap-2">
                  <input
                    aria-label={`Criterion ${i + 1}`}
                    value={r.criterion}
                    maxLength={60}
                    onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, criterion: e.target.value } : x)))}
                    placeholder="Innovation"
                    className="field flex-1 min-w-32"
                  />
                  <input
                    aria-label={`Score for criterion ${i + 1}`}
                    value={r.score}
                    inputMode="decimal"
                    onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, score: e.target.value } : x)))}
                    placeholder="8"
                    className="field w-20 tabular-nums"
                  />
                  <span className="text-sm text-ink-3">out of</span>
                  <input
                    aria-label={`Maximum for criterion ${i + 1}`}
                    value={r.outOf}
                    inputMode="decimal"
                    onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, outOf: e.target.value } : x)))}
                    placeholder="10"
                    className="field w-20 tabular-nums"
                  />
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={`Remove criterion ${i + 1}`}
                    onClick={() => setRows(rows.filter((_, j) => j !== i))}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </li>
              ))}
            </ul>
            {rows.length < 12 && (
              <button
                type="button"
                className="btn btn-ghost text-sm mt-2"
                onClick={() => setRows([...rows, { criterion: '', score: '', outOf: '10' }])}
              >
                <Plus className="w-4 h-4" />
                Add a score
              </button>
            )}
            {badRows > 0 && (
              <p role="alert" className="mt-1 text-sm text-danger">
                Give each score a criterion and a number between 0 and its maximum.
              </p>
            )}
          </fieldset>
          <div className="flex gap-2">
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving…' : 'Save notes'}
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => setEditing(false)} disabled={saving}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  );
};
