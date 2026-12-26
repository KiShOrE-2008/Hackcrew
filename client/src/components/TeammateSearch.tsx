import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Search } from 'lucide-react';
import { api } from '@/lib/api';
import { TeammateCandidate } from '@/lib/types';
import { getInitials } from '@/lib/utils';
import { Spinner } from './Loading';

const MIN_QUERY = 2;
const DEBOUNCE_MS = 400;

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** People with public profiles who said they are looking for a team, searchable by name, username or skill */
export const TeammateSearch: React.FC = () => {
  const [q, setQ] = useState('');
  const [people, setPeople] = useState<TeammateCandidate[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Answers already fetched, by query, so typing back to an earlier search costs nothing
  const cache = useRef(new Map<string, TeammateCandidate[]>());
  // One letter matches nearly everyone, so searching starts at two; until then the full list stays
  const query = q.trim().toLowerCase();
  const effective = query.length >= MIN_QUERY ? query : '';

  // Waits for a pause in typing before searching
  useEffect(() => {
    const cached = cache.current.get(effective);
    if (cached) {
      setPeople(cached);
      setError(null);
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      api
        .searchTeammates(effective)
        .then((found) => {
          cache.current.set(effective, found);
          if (!live) return;
          setPeople(found);
          setError(null);
        })
        .catch((err) => live && setError(err instanceof Error ? err.message : 'Please try again.'));
    }, DEBOUNCE_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [effective]);

  return (
    <section aria-labelledby="teammates-heading" className="bg-surface border border-rule rounded-2xl">
      <div className="px-5 pt-5">
        <h2 id="teammates-heading" className="font-display text-lg font-semibold">
          Find teammates
        </h2>
        <p className="mt-1 text-sm text-ink-2">
          People who are looking for a team. To be listed yourself, turn on "Looking for a team" under Profile → Public
          profile.
        </p>
        <label className="relative mt-3 block">
          <span className="sr-only">Search by name, username or skill</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-3" aria-hidden="true" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            maxLength={40}
            placeholder="React, design, Python…"
            className="field pl-9"
          />
        </label>
      </div>

      {error ? (
        <p role="alert" className="px-5 py-4 text-sm text-danger">
          {error}
        </p>
      ) : !people ? (
        <div className="px-5 py-4">
          <Spinner label="Looking for teammates…" />
        </div>
      ) : people.length === 0 ? (
        <p className="px-5 py-4 text-sm text-ink-3">
          {effective ? `Nobody looking for a team matches “${q.trim()}”.` : 'Nobody is looking for a team right now.'}
        </p>
      ) : (
        <ul className="mt-2 divide-y divide-rule">
          {people.map((p) => (
            <li key={p.handle} className="flex gap-3 px-5 py-3">
              <span className="w-9 h-9 rounded-full bg-accent-soft text-accent text-xs font-semibold flex items-center justify-center shrink-0">
                {getInitials(p.name)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">
                  <Link to={`/u/${p.handle}`} className="hover:text-accent">
                    {p.name}
                  </Link>{' '}
                  <span className="font-normal text-ink-3">@{p.handle}</span>
                </p>
                <p className="text-xs text-ink-3">
                  {plural(p.hackathons, 'hackathon')}
                  {p.wins > 0 && ` · ${plural(p.wins, 'win')}`}
                </p>
                {p.bio && <p className="mt-1 text-sm text-ink-2">{p.bio}</p>}
                {p.skills.length > 0 && (
                  <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Skills">
                    {p.skills.map((s) => (
                      <li key={s} className="rounded-full bg-sunken px-2 py-0.5 text-xs text-ink-2">
                        {s}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="h-2" />
    </section>
  );
};
