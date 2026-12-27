import React, { useState } from 'react';
import { Lightbulb, ThumbsUp, Trash2 } from 'lucide-react';
import { HackathonView } from '@/lib/types';
import { api } from '@/lib/api';

interface Props {
  hackathon: HackathonView;
  isOwner: boolean;
  onChange: (hackathon: HackathonView) => void;
  onToast: (title: string, message: string, type?: 'success' | 'alert' | 'info') => void;
}

/** Before kickoff: everyone adds ideas, the team votes, and the team lead picks the one to build */
export const IdeaBoard: React.FC<Props> = ({ hackathon, isOwner, onChange, onToast }) => {
  const ideas = hackathon.ideas ?? [];
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const ranked = [...ideas].sort((a, b) => b.votes - a.votes || a.createdAt.localeCompare(b.createdAt));

  const run = async (key: string, action: () => Promise<HackathonView>, done?: [string, string]) => {
    setBusy(key);
    try {
      onChange(await action());
      if (done) onToast(...done);
      return true;
    } catch (err) {
      onToast('Could not update the idea board', err instanceof Error ? err.message : 'Please try again.', 'alert');
      return false;
    } finally {
      setBusy(null);
    }
  };

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (title.trim().length < 3) return;
    if (await run('add', () => api.addIdea(hackathon.id, { title: title.trim(), description: description.trim() }))) {
      setTitle('');
      setDescription('');
    }
  };

  return (
    <section aria-labelledby="ideas-heading" className="bg-surface border border-rule rounded-2xl px-5 py-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="ideas-heading" className="font-display text-lg font-semibold">
          Idea board
        </h2>
        <span className="text-sm text-ink-3">Add ideas, vote, then the team lead picks one</span>
      </div>

      {ranked.length === 0 ? (
        <div className="mt-3 flex gap-3">
          <span className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 bg-sunken text-ink-3" aria-hidden="true">
            <Lightbulb className="w-5 h-5" />
          </span>
          <p className="text-sm text-ink-3">No ideas yet. Add the first one below; teammates can add theirs and vote.</p>
        </div>
      ) : (
        <ul className="mt-3 space-y-2">
          {ranked.map((idea) => (
            <li
              key={idea.id}
              className={`rounded-xl border px-4 py-3 ${idea.chosen ? 'border-ok bg-ok-soft' : 'border-rule'}`}
            >
              <div className="flex flex-wrap items-start gap-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {idea.title}
                    {idea.chosen && <span className="ml-2 text-xs font-semibold text-ok">Chosen</span>}
                  </p>
                  {idea.description && <p className="mt-0.5 text-sm text-ink-2 whitespace-pre-line">{idea.description}</p>}
                  <p className="mt-1 text-xs text-ink-3">Added by {idea.authorName}</p>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => run(`vote-${idea.id}`, () => api.voteIdea(hackathon.id, idea.id))}
                    aria-pressed={idea.voted}
                    aria-label={`${idea.voted ? 'Take back your vote for' : 'Vote for'} ${idea.title}, ${idea.votes} ${idea.votes === 1 ? 'vote' : 'votes'}`}
                    className={`btn text-sm py-1.5 ${idea.voted ? 'btn-primary' : 'btn-secondary'}`}
                  >
                    <ThumbsUp className="w-4 h-4" />
                    <span className="tabular-nums">{idea.votes}</span>
                  </button>
                  {idea.canRemove && (
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => confirm(`Remove the idea "${idea.title}"?`) && run(`remove-${idea.id}`, () => api.removeIdea(hackathon.id, idea.id))}
                      className="icon-btn hover:text-danger"
                      aria-label={`Remove the idea ${idea.title}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
              {isOwner && !idea.chosen && (
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() =>
                    confirm(`Build "${idea.title}"? It becomes the problem statement, replacing the current one.`) &&
                    run(`choose-${idea.id}`, () => api.chooseIdea(hackathon.id, idea.id), [
                      'Idea chosen',
                      'It is now the problem statement. Open Suggest or copy tasks to plan it.',
                    ])
                  }
                  className="mt-2 text-sm text-accent hover:underline"
                >
                  Build this one
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={add} className="mt-4 space-y-2">
        <label htmlFor="idea-title" className="field-label">
          Your idea
        </label>
        <input
          id="idea-title"
          value={title}
          maxLength={120}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="A voice assistant that books clinic visits"
          className="field"
        />
        <label htmlFor="idea-description" className="sr-only">
          Details (optional)
        </label>
        <textarea
          id="idea-description"
          rows={2}
          maxLength={2000}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Details (optional): who it's for, what it does, why it could win"
          className="field resize-y"
        />
        <button type="submit" className="btn btn-secondary" disabled={busy !== null || title.trim().length < 3}>
          {busy === 'add' ? 'Adding…' : 'Add idea'}
        </button>
      </form>
    </section>
  );
};
