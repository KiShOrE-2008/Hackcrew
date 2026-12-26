import React, { useState } from 'react';
import { NotebookPen } from 'lucide-react';
import { HackathonRetro } from '@/lib/types';

interface Props {
  retro: HackathonRetro;
  onSave: (retro: HackathonRetro) => Promise<boolean>;
}

/** The team's notes once a hackathon is over, kept for the next one. Only the team sees them */
export const RetroPanel: React.FC<Props> = ({ retro, onSave }) => {
  const empty = !retro.wentWell.trim() && !retro.change.trim();
  const [draft, setDraft] = useState(retro);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    if (await onSave({ wentWell: draft.wentWell.trim(), change: draft.change.trim() })) setEditing(false);
    setSaving(false);
  };

  return (
    <section aria-labelledby="retro-heading" className="bg-surface border border-rule rounded-2xl px-5 py-5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="retro-heading" className="font-display text-lg font-semibold">
          Lessons learned
        </h2>
        {!editing && (
          <button
            onClick={() => {
              setDraft(retro);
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
