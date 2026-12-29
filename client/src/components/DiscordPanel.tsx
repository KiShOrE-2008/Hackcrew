import React, { useCallback, useEffect, useState } from 'react';
import { MessageSquare } from 'lucide-react';
import { DiscordSteps } from '@/components/DiscordSteps';
import { Spinner } from '@/components/Loading';
import { api } from '@/lib/api';
import type { DiscordChannel, DiscordCode } from '@/lib/types';

interface Props {
  kind: 'hackathon' | 'project';
  id: string;
  // Only the team lead or project owner, with a regular account, can connect a channel
  canConnect: boolean;
}

// Projects have no deadline reminders
const UPDATES = {
  hackathon: 'deadline reminders, finished tasks and new teammates',
  project: 'finished cards and new teammates',
};
const capitalized = (text: string) => text[0].toUpperCase() + text.slice(1);

/** The Discord channel that gets the updates of a hackathon or project; nothing where the bot is not set up */
export const DiscordPanel: React.FC<Props> = ({ kind, id, canConnect }) => {
  const [state, setState] = useState<{ ready: boolean; channel: DiscordChannel | null } | null>(null);
  const [code, setCode] = useState<DiscordCode | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api
      .discordChannel(kind, id)
      .then((s) => {
        setState(s);
        if (s.channel) setCode(null);
      })
      .catch(() => {});
  }, [kind, id]);
  useEffect(load, [load]);
  const expire = useCallback(() => setCode(null), []);

  if (!state || (!state.channel && !(state.ready && canConnect))) return null;
  const { channel } = state;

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
    <section aria-labelledby="discord-heading" className="bg-surface border border-rule rounded-2xl px-5 py-5">
      <h2 id="discord-heading" className="font-display text-lg font-semibold">
        Discord
      </h2>
      <p className="mt-2 text-sm text-ink-2 wrap-anywhere" aria-live="polite">
        {channel ? (
          <>
            {capitalized(UPDATES[kind])} are posted in <span className="font-medium text-ink">#{channel.name}</span>. Teammates who link their
            Discord under Profile → Notifications can use <code className="font-mono text-ink">/add</code>,{' '}
            <code className="font-mono text-ink">/tasks</code> and <code className="font-mono text-ink">/status</code> there.
          </>
        ) : (
          `Post ${UPDATES[kind]} in your team's channel, and add or finish ${kind === 'project' ? 'cards' : 'tasks'} from there. Everyone in the channel sees the updates.`
        )}
      </p>
      {channel?.problem && (
        <p role="alert" className="mt-3 rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn">
          The last update did not arrive. {channel.problem} {canConnect && 'Fix it in Discord, or disconnect and connect again.'}
        </p>
      )}
      {code && <DiscordSteps code={code} command="/connect" where="In the channel that should get the updates" onLook={load} onExpire={expire} />}
      {canConnect &&
        (channel ? (
          <button
            type="button"
            disabled={busy}
            className="btn btn-ghost text-sm mt-2 -ml-2"
            onClick={() =>
              run(async () => {
                await api.disconnectDiscordChannel(kind, id);
                setState({ ...state, channel: null });
              })
            }
          >
            Disconnect
          </button>
        ) : (
          !code && (
            <button
              type="button"
              disabled={busy}
              className="btn btn-secondary text-sm py-1.5 mt-3"
              onClick={() => run(async () => setCode(await api.connectDiscordChannel(kind, id)))}
            >
              {busy ? <Spinner className="w-4 h-4" /> : <MessageSquare className="w-4 h-4" />}
              Connect a channel
            </button>
          )
        ))}
      {error && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error}
        </p>
      )}
    </section>
  );
};
