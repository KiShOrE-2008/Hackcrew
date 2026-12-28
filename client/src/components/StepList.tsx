import React from 'react';
import { Link } from 'react-router';
import { Check, X } from 'lucide-react';

export interface Step {
  label: string;
  hint: string;
  done: boolean;
  // What the step opens: a button or a link; neither leaves it as plain text
  action?: () => void;
  to?: string;
}

interface Props {
  id: string;
  title: string;
  steps: Step[];
  closeLabel: string;
  onClose: () => void;
}

/** A short list of things to set up, ticked off as they get done, that can be closed for good */
export const StepList: React.FC<Props> = ({ id, title, steps, closeLabel, onClose }) => (
  <section aria-labelledby={id} className="bg-surface border border-rule rounded-2xl px-5 py-5">
    <div className="flex items-start justify-between gap-3">
      <div>
        <h2 id={id} className="font-display text-lg font-semibold">
          {title}
        </h2>
        <p className="text-sm text-ink-2">
          {steps.filter((s) => s.done).length} of {steps.length} done
        </p>
      </div>
      <button type="button" onClick={onClose} className="icon-btn" aria-label={closeLabel}>
        <X className="w-4 h-4" />
      </button>
    </div>
    <ol className="mt-3 grid gap-2 sm:grid-cols-2">
      {steps.map((s) => (
        <li key={s.label} className="flex items-start gap-3 rounded-xl border border-rule px-4 py-3">
          <span
            className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
              s.done ? 'border-ok bg-ok text-white' : 'border-rule-strong'
            }`}
            aria-hidden="true"
          >
            {s.done && <Check className="w-3 h-3" strokeWidth={3} />}
          </span>
          <div className="min-w-0 text-sm">
            {s.done ? (
              <p className="text-ink-3 line-through">
                {s.label}
                <span className="sr-only"> (done)</span>
              </p>
            ) : s.action ? (
              <button type="button" onClick={s.action} className="tap-area text-left font-medium text-accent hover:underline">
                {s.label}
              </button>
            ) : s.to ? (
              <Link to={s.to} className="tap-area font-medium text-accent hover:underline">
                {s.label}
              </Link>
            ) : (
              <p className="font-medium">{s.label}</p>
            )}
            <p className="text-xs text-ink-3">{s.hint}</p>
          </div>
        </li>
      ))}
    </ol>
  </section>
);
