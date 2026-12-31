import React, { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Flame, Trophy } from 'lucide-react';
import { api } from '@/lib/api';
import { LeaderboardRow } from '@/lib/types';
import { Menu } from '@/components/ui/Menu';

type Column = 'wins' | 'hackathons' | 'currentStreak' | 'longestStreak';
const COLUMNS: { id: Column; label: string }[] = [
  { id: 'wins', label: 'Wins' },
  { id: 'hackathons', label: 'Hackathons' },
  { id: 'currentStreak', label: 'Current streak' },
  { id: 'longestStreak', label: 'Longest streak' },
];

/** Wins, hackathons and streaks among friends who joined the leaderboard */
export const Leaderboard: React.FC = () => {
  const [board, setBoard] = useState<{ joined: boolean; rows: LeaderboardRow[] } | null>(null);
  const [sort, setSort] = useState<Column>('wins');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = () =>
    api
      .leaderboard()
      .then(setBoard)
      .catch((err) => setError(err instanceof Error ? err.message : 'Please try again.'));
  useEffect(() => {
    void load();
  }, []);

  const change = async (joined: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await api.joinLeaderboard(joined);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const rows = [...(board?.rows ?? [])].sort((a, b) => b[sort] - a[sort] || b.wins - a.wins || a.name.localeCompare(b.name));
  // Equal numbers share a place
  const placeOf = (r: LeaderboardRow) => rows.filter((x) => x[sort] > r[sort]).length + 1;

  return (
    <section aria-labelledby="leaderboard-heading" className="bg-surface border border-rule rounded-2xl px-5 py-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="leaderboard-heading" className="font-display text-lg font-semibold">
          Leaderboard
        </h2>
        {board?.joined && (
          <button type="button" onClick={() => change(false)} disabled={busy} className="btn btn-ghost text-sm">
            Leave
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
      {!board ? (
        !error && <p className="mt-2 text-sm text-ink-3">Loading…</p>
      ) : !board.joined ? (
        <>
          <p className="mt-2 text-sm text-ink-2">
            Compare wins, hackathons and streaks with your friends. Friends who joined see your totals, and you see
            theirs. Hackathons you hid from your profile never count.
          </p>
          <button type="button" onClick={() => change(true)} disabled={busy} className="btn btn-secondary mt-3">
            <Trophy className="w-4 h-4" />
            Join the leaderboard
          </button>
        </>
      ) : (
        <>
          <div className="mt-3 flex items-center gap-2 text-sm text-ink-2">
            <span aria-hidden="true">Rank by</span>
            <Menu
              id="leaderboard-sort"
              label="Rank by"
              value={sort}
              onChange={(v) => setSort(v as Column)}
              options={COLUMNS.map((c) => ({ value: c.id, label: c.label }))}
              className="w-auto py-1"
            />
          </div>
          <ol className="mt-3 divide-y divide-rule">
            {rows.map((r) => (
              <li key={r.userId} className={`flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 ${r.isMe ? 'font-medium' : ''}`}>
                <span className="w-6 text-right tabular-nums text-ink-3">{placeOf(r)}</span>
                <span className="min-w-0 flex-1 truncate text-sm">
                  {r.profilePublic && !r.isMe ? (
                    <Link to={`/u/${r.username}`} className="hover:text-accent">
                      {r.name}
                    </Link>
                  ) : (
                    r.name
                  )}
                  {r.isMe && <span className="font-normal text-ink-3"> (you)</span>}
                </span>
                <span className="flex flex-wrap gap-x-3 pl-9 text-xs font-normal tabular-nums text-ink-2 sm:pl-0">
                  <span>
                    {r.wins} {r.wins === 1 ? 'win' : 'wins'}
                  </span>
                  <span>
                    {r.hackathons} {r.hackathons === 1 ? 'hackathon' : 'hackathons'}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Flame className="w-3 h-3" aria-hidden="true" />
                    {r.currentStreak} now, {r.longestStreak} best
                  </span>
                </span>
              </li>
            ))}
          </ol>
          {rows.length === 1 && <p className="mt-1 text-sm text-ink-3">None of your friends has joined yet.</p>}
        </>
      )}
    </section>
  );
};
