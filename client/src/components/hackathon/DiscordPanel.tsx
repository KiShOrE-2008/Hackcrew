import React, { useCallback, useEffect, useState } from 'react';
import { MessageSquare } from 'lucide-react';
import { DiscordSteps } from '@/components/DiscordSteps';
import { Spinner } from '@/components/Loading';
import { api } from '@/lib/api';
import type { DiscordChannel, DiscordCode } from '@/lib/types';

interface Props {
  hackathonId: string;
  // Only the team lead with a regular account can connect a channel
  canConnect: boolean;
}

/** The Discord channel that gets this hackathon's updates; nothing where the bot is not set up */
export const DiscordPanel: React.FC<Props> = ({ hackathonId, canConnect }) => {
  const [state, setState] = useState<{ ready: boolean; channel: DiscordChannel | null } | null>(null);
  const [code, setCode] = useState<DiscordCode | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api
      .hackathonDiscord(hackathonId)
      .then((s) => {
        setState(s);
        if (s.channel) setCode(null);
      })
      .catch(() => {});
  }, [hackathonId]);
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
            Deadline reminders, finished tasks and new teammates are posted in <span className="font-medium text-ink">#{channel.name}</span>.
          </>
        ) : (
          "Post deadline reminders, finished tasks and new teammates in your team's channel. Everyone in the channel sees them."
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
                await api.disconnectHackathonDiscord(hackathonId);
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
              onClick={() => run(async () => setCode(await api.connectHackathonDiscord(hackathonId)))}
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
