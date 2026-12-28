import React, { useCallback, useEffect, useState } from 'react';
import { MessageSquare } from 'lucide-react';
import { api } from '@/lib/api';
import type { DiscordCode } from '@/lib/types';
import { DiscordSteps } from './DiscordSteps';
import { Spinner } from './Loading';

/** Links the person's Discord, so the bot can answer /deadlines and /tasks; nothing where the bot is not set up */
export const DiscordAccount: React.FC = () => {
  const [state, setState] = useState<{ ready: boolean; name: string | null } | null>(null);
  const [code, setCode] = useState<DiscordCode | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api
      .discordAccount()
      .then((s) => {
        setState(s);
        if (s.name) setCode(null);
      })
      .catch(() => {});
  }, []);
  useEffect(load, [load]);
  const expire = useCallback(() => setCode(null), []);

  if (!state || (!state.ready && !state.name)) return null;

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not work. Try again.');
    }
    setBusy(false);
  };

  return (
    <div className="mt-3 rounded-xl bg-sunken px-4 py-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <span className={`grid place-items-center w-10 h-10 rounded-full shrink-0 ${state.name ? 'bg-ok-soft text-ok' : 'bg-accent-soft text-accent'}`}>
          <MessageSquare className="w-5 h-5" />
        </span>
        <p className="flex-1 min-w-[12rem] text-sm text-ink" aria-live="polite">
          <span className="font-medium">Discord. </span>
          {state.name
            ? `Linked to ${state.name}. Send the bot /deadlines or /tasks; only you see the answers.`
            : 'Ask the bot what is due and what is assigned to you. Your answers are only shown to you.'}
        </p>
        {state.name ? (
          <button
            type="button"
            disabled={busy}
            className="btn btn-ghost"
            onClick={() =>
              run(async () => {
                await api.unlinkDiscord();
                setState({ ...state, name: null });
              })
            }
          >
            Unlink
          </button>
        ) : (
          !code && (
            <button type="button" disabled={busy} className="btn btn-secondary" onClick={() => run(async () => setCode(await api.linkDiscord()))}>
              {busy ? <Spinner className="w-4 h-4" /> : <MessageSquare className="w-4 h-4" />}
              Link Discord
            </button>
          )
        )}
      </div>
      {code && <DiscordSteps code={code} command="/link" where="In any channel, or a message to the bot" onLook={load} onExpire={expire} />}
      {error && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
};
