import React, { useState } from 'react';
import { Check, CircleAlert, CircleCheck, CircleHelp, ExternalLink, Lock, X } from 'lucide-react';
import { api } from '@/lib/api';
import { LinkCheck, SubmissionLinks } from '@/lib/types';
import { SUBMISSION_FIELDS as FIELDS, submissionReadiness } from '@/lib/hackathon';

const FINDING: Record<Exclude<LinkCheck['state'], 'missing'>, { Icon: typeof Lock; color: string }> = {
  ok: { Icon: CircleCheck, color: 'text-ok' },
  private: { Icon: Lock, color: 'text-danger' },
  broken: { Icon: CircleAlert, color: 'text-danger' },
  unsure: { Icon: CircleHelp, color: 'text-warn' },
};

/** The whole check in one line */
function verdict(checks: LinkCheck[]) {
  const count = (...states: LinkCheck['state'][]) => checks.filter((c) => states.includes(c.state)).length;
  const links = (n: number) => `${n} ${n === 1 ? 'link' : 'links'}`;
  const bad = count('private', 'broken');
  if (bad) return { tone: 'bg-danger-soft text-danger', text: `${links(bad)} judges can't open. Fix ${bad === 1 ? 'it' : 'them'} before you submit.` };
  const missing = count('missing');
  if (missing) return { tone: 'bg-warn-soft text-warn', text: `Every link added so far is fine, but ${links(missing)} ${missing === 1 ? 'is' : 'are'} missing.` };
  const unsure = count('unsure');
  if (unsure) return { tone: 'bg-warn-soft text-warn', text: `Open ${links(unsure)} yourself in a private window. The others work.` };
  return { tone: 'bg-ok-soft text-ok', text: 'Every link opens for the judges. You can submit.' };
}

interface Props {
  hackathonId: string;
  links: SubmissionLinks;
  onSave: (links: SubmissionLinks) => Promise<boolean>;
}

export const SubmissionChecklist: React.FC<Props> = ({ hackathonId, links, onSave }) => {
  const [draft, setDraft] = useState<SubmissionLinks>(links);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [checks, setChecks] = useState<LinkCheck[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const check = async () => {
    setChecking(true);
    setCheckError(null);
    try {
      setChecks(await api.checkLinks(hackathonId));
    } catch (err) {
      setChecks(null);
      setCheckError(err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setChecking(false);
    }
  };
  const bad = (key: keyof SubmissionLinks) => checks?.some((c) => c.key === key && (c.state === 'private' || c.state === 'broken'));
  const findingFor = (key: keyof SubmissionLinks) => {
    const c = checks?.find((x) => x.key === key);
    if (!c || c.state === 'missing') return null;
    const { Icon, color } = FINDING[c.state];
    return (
      <p className={`mt-1 flex items-start gap-1.5 text-xs ${color}`}>
        <Icon className="mt-px w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        {c.message}
      </p>
    );
  };
  const { done, total, ready } = submissionReadiness(links);
  const changed = FIELDS.some((f) => draft[f.key].trim() !== links[f.key]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const trimmed = Object.fromEntries(FIELDS.map((f) => [f.key, draft[f.key].trim()])) as unknown as SubmissionLinks;
    if (await onSave(trimmed)) {
      setEditing(false);
      // What was found out about the old links says nothing about the new ones
      setChecks(null);
    }
    setSaving(false);
  };

  return (
    <section aria-labelledby="submission-heading" className="bg-surface border border-rule rounded-2xl px-5 py-5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="submission-heading" className="font-display text-lg font-semibold">
          Submission checklist
        </h2>
        <span className={`text-sm ${ready ? 'text-ok font-medium' : 'text-ink-3'}`}>
          {ready ? 'Ready to submit' : `${done} of ${total} added`}
        </span>
      </div>

      {!editing ? (
        <>
          <ul className="mt-3 text-sm divide-y divide-rule">
            {FIELDS.map((f) => (
              <li key={f.key} className="py-2.5">
                <div className="flex items-center justify-between gap-4">
                  <span className="flex items-center gap-2 text-ink">
                    <span
                      className={`tap-area w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${
                        bad(f.key) ? 'bg-danger text-white' : links[f.key] ? 'bg-ok text-white' : 'border border-dashed border-rule-strong'
                      }`}
                      aria-hidden="true"
                    >
                      {bad(f.key) ? <X className="w-3 h-3" strokeWidth={3} /> : links[f.key] && <Check className="w-3 h-3" strokeWidth={3} />}
                    </span>
                    {f.label}
                  </span>
                  {links[f.key] ? (
                    <a
                      href={links[f.key]}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-accent hover:underline inline-flex items-center gap-1 min-w-0"
                    >
                      <span className="truncate max-w-48">{links[f.key].replace(/^https?:\/\//, '')}</span>
                      <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                    </a>
                  ) : (
                    <span className="text-ink-3">Not added</span>
                  )}
                </div>
                {findingFor(f.key)}
              </li>
            ))}
          </ul>
          <div role="status">
            {checks && <p className={`mt-3 rounded-lg px-4 py-3 text-sm font-medium ${verdict(checks).tone}`}>{verdict(checks).text}</p>}
          </div>
          {checkError && (
            <p role="alert" className="mt-3 text-sm text-danger">
              {checkError}
            </p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {done > 0 && (
              <button type="button" onClick={check} disabled={checking} className="btn btn-primary">
                {checking ? 'Opening every link…' : checks ? 'Check again' : 'Check the links'}
              </button>
            )}
            <button
              onClick={() => {
                setDraft(links);
                setEditing(true);
              }}
              className="btn btn-secondary"
            >
              {done ? 'Edit links' : 'Add links'}
            </button>
          </div>
          {done > 0 && !checks && (
            <p className="mt-2 text-xs text-ink-3">Opens each link without signing in, as the judges will, and tells you if the repository is still private.</p>
          )}
        </>
      ) : (
        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          {FIELDS.map((f) => (
            <div key={f.key}>
              <label htmlFor={`sub-${f.key}`} className="field-label">
                {f.label}
              </label>
              <input
                id={`sub-${f.key}`}
                type="url"
                value={draft[f.key]}
                onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))}
                placeholder={f.placeholder}
                className="field"
              />
            </div>
          ))}
          <div className="flex gap-2">
            <button type="submit" className="btn btn-primary" disabled={!changed || saving}>
              {saving ? 'Saving…' : 'Save links'}
            </button>
            <button type="button" onClick={() => setEditing(false)} className="btn btn-ghost">
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  );
};
