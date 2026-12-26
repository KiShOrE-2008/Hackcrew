import React, { useState } from 'react';
import { Link } from 'react-router';
import { Compass } from 'lucide-react';
import { HackathonView } from '@/lib/types';
import { api } from '@/lib/api';

interface Props {
  hackathon: HackathonView;
  isOwner: boolean;
  isDemo: boolean;
  onListed: (listedEventId: string | null) => void;
  onToast: (title: string, message: string, type?: 'success' | 'alert' | 'info') => void;
}

/** Shares the hackathon's public details on the Discover page, so other teams can find and add it */
export const DiscoverPanel: React.FC<Props> = ({ hackathon, isOwner, isDemo, onListed, onToast }) => {
  const [busy, setBusy] = useState(false);
  const listed = Boolean(hackathon.listedEventId);
  const upcoming = Boolean(hackathon.submissionDeadline && new Date(hackathon.submissionDeadline) > new Date());

  // Added from Discover, or nothing the viewer can do: only a short note, or nothing at all
  if (hackathon.fromEventId) {
    return (
      <p className="text-sm text-ink-3 px-1">
        <Compass className="inline w-4 h-4 mr-1 -mt-0.5" aria-hidden="true" />
        Added from <Link to="/discover" className="text-accent hover:underline">Discover</Link>.
      </p>
    );
  }
  if (!isOwner || (!listed && !upcoming)) return null;

  const run = async (action: () => Promise<string | null>, done: [string, string]) => {
    setBusy(true);
    try {
      onListed(await action());
      onToast(...done);
    } catch (err) {
      onToast('Could not change the listing', err instanceof Error ? err.message : 'Please try again.', 'alert');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="discover-heading" className="bg-surface border border-rule rounded-2xl px-5 py-5">
      <h2 id="discover-heading" className="font-display text-lg font-semibold">
        Discover
      </h2>
      {listed ? (
        <>
          <p className="mt-2 text-sm text-ink-2">
            Listed on Discover. Other teams see its name, track, dates, mode and website, and your edits show there too.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link to="/discover" className="btn btn-secondary text-sm py-1.5">
              View
            </Link>
            <button
              disabled={busy}
              className="btn btn-secondary text-sm py-1.5"
              onClick={() =>
                run(async () => {
                  await api.unlistEvent(hackathon.listedEventId!);
                  return null;
                }, ['Taken off Discover', 'Hackathons people already added stay theirs.'])
              }
            >
              Take off Discover
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="mt-2 text-sm text-ink-2">
            Share this hackathon so other teams can find and add it. Only its name, track, dates, mode and website are
            shown, never your team, problem statement or tasks.
          </p>
          {isDemo ? (
            <p className="mt-2 text-xs text-ink-3">Demo accounts can't list hackathons.</p>
          ) : (
            <button
              disabled={busy}
              className="btn btn-secondary text-sm py-1.5 mt-3"
              onClick={() =>
                run(async () => (await api.listHackathon(hackathon.id)).id, ['Listed on Discover', 'Other teams can now find it.'])
              }
            >
              <Compass className="w-4 h-4" />
              List on Discover
            </button>
          )}
        </>
      )}
    </section>
  );
};
