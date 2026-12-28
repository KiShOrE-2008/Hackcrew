import React from 'react';
import { Sparkles } from 'lucide-react';
import type { AiStatus } from '@/lib/types';
import { Spinner } from './Loading';

interface Props {
  status: AiStatus | null;
  label: string;
  // What is sent, to finish "Sends … to Groq"
  sends: string;
  busy: boolean;
  error: string | null;
  onAsk: () => void;
}

/** An AI button that says what it sends and where, before anything is sent; nothing where AI is off */
export const AiNote: React.FC<Props> = ({ status, label, sends, busy, error, onAsk }) => {
  if (!status?.enabled) return null;
  return (
    <div className="rounded-xl border border-rule bg-surface px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button type="button" onClick={onAsk} disabled={busy || status.left === 0} className="btn btn-secondary text-sm py-1.5">
          {busy ? <Spinner className="w-4 h-4" /> : <Sparkles className="w-4 h-4" aria-hidden="true" />}
          {busy ? 'Asking…' : label}
        </button>
        <p className="flex-1 min-w-[12rem] text-xs text-ink-3">
          Sends {sends} to Groq, an outside AI service. Check what it writes.{' '}
          {status.left === 0 ? 'You have used all your answers for today.' : `${status.left} left today.`}
        </p>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
};
