import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { CheckSquare, KanbanSquare, Search, Trophy, UserRound } from 'lucide-react';
import { api } from '@/lib/api';
import { OPEN_SEARCH } from '@/lib/search';
import { SearchResults } from '@/lib/types';

const GROUPS = [
  { key: 'hackathons', label: 'Hackathons', Icon: Trophy },
  { key: 'tasks', label: 'Tasks', Icon: CheckSquare },
  { key: 'projects', label: 'Projects', Icon: KanbanSquare },
  { key: 'people', label: 'People', Icon: UserRound },
] as const;

/** One box for everything: hackathons, tasks, projects and people. Arrow keys move, Enter opens, Escape closes */
const SearchEverything: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ q: string; results: SearchResults } | null>(null);
  const [failed, setFailed] = useState(false);
  const [active, setActive] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const q = query.trim();

  useEffect(() => {
    if (q.length < 2) return;
    let live = true;
    const timer = setTimeout(() => {
      api
        .searchEverything(q)
        .then((results) => {
          if (!live) return;
          setFound({ q, results });
          setFailed(false);
          setActive(0);
        })
        .catch(() => live && setFailed(true));
    }, 200);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [q]);

  // The page behind stays put, and gets the focus back afterwards
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener('keydown', onKey);
      before?.focus?.();
    };
  }, [onClose]);

  const results = q.length >= 2 ? found?.results : undefined;
  const hits = results ? GROUPS.flatMap((g) => results[g.key]) : [];
  const open = (url: string) => {
    onClose();
    navigate(url);
  };
  const move = (to: number) => {
    setActive(to);
    list.current?.querySelector(`#search-hit-${to}`)?.scrollIntoView({ block: 'nearest' });
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Tab') {
      // The box is the only stop; the results are reached with the arrows
      e.preventDefault();
    } else if (hits.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      move((active + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length);
    } else if (e.key === 'Enter' && found?.q === q && hits[active]) {
      e.preventDefault();
      open(hits[active].url);
    }
  };

  let index = -1;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center p-3 sm:pt-[12vh]">
      <button type="button" tabIndex={-1} className="fixed inset-0 bg-scrim cursor-default" aria-label="Close search" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-label="Search everything" className="relative flex max-h-[80dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-rule bg-paper shadow-2xl shadow-ink/20 animate-rise">
        <div className="flex items-center gap-2 border-b border-rule pl-4 pr-2">
          <Search className="w-5 h-5 shrink-0 text-ink-3" aria-hidden="true" />
          <input
            autoFocus
            type="text"
            role="combobox"
            aria-label="Search everything"
            aria-expanded={hits.length > 0}
            aria-controls="search-results"
            aria-activedescendant={hits.length ? `search-hit-${active}` : undefined}
            autoComplete="off"
            enterKeyHint="search"
            maxLength={60}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Hackathons, tasks, projects, people"
            className="h-14 w-full min-w-0 bg-transparent text-base placeholder:text-ink-3 focus:outline-none"
          />
          <button type="button" tabIndex={-1} onClick={onClose} className="btn btn-ghost text-sm">
            Close
          </button>
        </div>
        <div ref={list} id="search-results" role="listbox" aria-label="Results" className="overflow-y-auto">
          {results &&
            GROUPS.map(({ key, label, Icon }) =>
              results[key].length ? (
                <div key={key} role="group" aria-label={label} className="py-2">
                  <p className="px-4 pb-1 text-xs font-medium text-ink-3" aria-hidden="true">
                    {label}
                  </p>
                  {results[key].map((hit) => {
                    index++;
                    const at = index;
                    return (
                      <div
                        key={hit.id}
                        id={`search-hit-${at}`}
                        role="option"
                        aria-selected={at === active}
                        onMouseMove={() => at !== active && setActive(at)}
                        onClick={() => open(hit.url)}
                        className={`flex min-h-11 cursor-pointer items-center gap-3 px-4 py-2 ${at === active ? 'bg-accent-soft' : ''}`}
                      >
                        <Icon className="w-4 h-4 shrink-0 text-ink-3" aria-hidden="true" />
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium">{hit.title}</span>
                          {hit.detail && <span className="block truncate text-xs text-ink-3">{hit.detail}</span>}
                        </span>
                      </div>
                    );
                  })}
                </div>
              ) : null
            )}
        </div>
        <p role="status" className={hits.length ? 'sr-only' : 'px-4 py-5 text-sm text-ink-3'}>
          {q.length < 2
            ? 'Type at least two letters.'
            : failed
              ? 'The search could not be reached. Check your connection and try again.'
              : found?.q !== q
                ? 'Searching…'
                : hits.length
                  ? `${hits.length} results`
                  : `Nothing matches "${q}".`}
        </p>
      </div>
    </div>
  );
};

/** Shows the search when the header asks for it; outside the pages, so one finishing to load does not close it */
export const SearchHost: React.FC = () => {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(OPEN_SEARCH, show);
    return () => window.removeEventListener(OPEN_SEARCH, show);
  }, []);
  return open ? <SearchEverything onClose={close} /> : null;
};
