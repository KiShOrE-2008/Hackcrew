import React, { useCallback, useEffect, useState } from 'react';
import { Lock, Search } from 'lucide-react';
import { GitHubLogo } from '@/components/ProviderLogos';
import { Spinner } from '@/components/Loading';
import { api } from '@/lib/api';
import { isNativeApp } from '@/lib/pwa';
import { timeAgo } from '@/lib/project';
import { GitHubAccess, GitHubRepoChoice } from '@/lib/types';

interface Props {
  // The repository link in the form now
  value: string;
  onPick: (repo: GitHubRepoChoice) => void;
  onClear: () => void;
}

const sameRepo = (a: string, b: string) => a.replace(/(\.git)?\/*$/, '').toLowerCase() === b.toLowerCase();

/** Connect GitHub, then pick one of your repositories. Shows nothing when this server has no GitHub App */
export const GitHubRepoPicker: React.FC<Props> = ({ value, onPick, onClear }) => {
  const [access, setAccess] = useState<GitHubAccess | null>(null);
  const [repos, setRepos] = useState<GitHubRepoChoice[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [now] = useState(() => Date.now());

  const load = useCallback(async () => {
    try {
      const found = await api.gitHubAccess();
      setAccess(found);
      setError(null);
      if (found.available && found.accounts.length > 0) setRepos(await api.gitHubRepos());
      else setRepos(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Your repositories could not be loaded.');
    }
  }, []);

  // GitHub opens in its own tab so nothing typed here is lost; coming back to this tab picks up what changed
  useEffect(() => {
    const timer = setTimeout(load, 0);
    window.addEventListener('focus', load);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('focus', load);
    };
  }, [load]);

  if (!access) {
    return error ? (
      <p role="alert" className="text-sm text-danger">
        {error}
      </p>
    ) : null;
  }
  if (!access.available) return null;

  if (access.accounts.length === 0) {
    return (
      <div className="rounded-xl border border-rule bg-sunken px-4 py-4">
        <p className="text-sm font-medium text-ink">Bring in a GitHub repository</p>
        <p className="mt-1 text-sm text-ink-2">
          Choose which repositories to share, private ones included. Hackcrew only reads them.
        </p>
        {isNativeApp() ? (
          <p className="mt-2 text-sm text-ink-3">Connect GitHub from your profile on the Hackcrew website, then pick a repository here.</p>
        ) : (
          <a href="/api/github/connect" target="_blank" rel="noopener" className="btn btn-secondary text-sm mt-3">
            <GitHubLogo />
            Connect GitHub
          </a>
        )}
      </div>
    );
  }

  const picked = repos?.find((r) => sameRepo(value, r.url));
  if (picked && !open) {
    return (
      <div className="rounded-xl border border-rule bg-sunken px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <span className="flex items-center gap-2 min-w-0 text-sm font-medium text-ink">
            <GitHubLogo className="w-4 h-4 shrink-0" />
            <span className="break-all">{picked.fullName}</span>
            {picked.private && <PrivateTag />}
          </span>
          <span className="flex gap-1">
            <button type="button" onClick={() => setOpen(true)} className="btn btn-ghost text-sm py-1">
              Change
            </button>
            <button type="button" onClick={onClear} className="btn btn-ghost text-sm py-1">
              Remove
            </button>
          </span>
        </div>
        {picked.private && (
          <p className="mt-2 text-sm text-ink-2">
            Everyone on this project will see its description, commit messages and pull request titles.
          </p>
        )}
      </div>
    );
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="btn btn-secondary text-sm">
        <GitHubLogo />
        Choose from GitHub
      </button>
    );
  }

  const words = query.trim().toLowerCase();
  const shown = (repos ?? []).filter((r) => `${r.fullName} ${r.description}`.toLowerCase().includes(words));
  return (
    <div className="rounded-xl border border-rule bg-sunken px-4 py-4">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor="repo-search" className="text-sm font-medium text-ink">
          Your GitHub repositories
        </label>
        <button type="button" onClick={() => setOpen(false)} className="btn btn-ghost text-sm py-1">
          Close
        </button>
      </div>
      <div className="relative mt-2">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-3" aria-hidden="true" />
        <input
          id="repo-search"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          // Enter here should search, not create the project
          onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
          placeholder="Search by name"
          className="field"
          style={{ paddingLeft: '2.25rem' }}
          autoFocus
        />
      </div>
      {error ? (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error}
        </p>
      ) : !repos ? (
        <p className="mt-3 flex items-center gap-2 text-sm text-ink-3">
          <Spinner /> Loading your repositories…
        </p>
      ) : shown.length === 0 ? (
        <p className="mt-3 text-sm text-ink-3">{words ? `No repository matches “${query.trim()}”.` : 'No repositories are shared yet.'}</p>
      ) : (
        <ul className="mt-3 max-h-64 overflow-y-auto rounded-lg border border-rule bg-paper divide-y divide-rule">
          {shown.slice(0, 100).map((r) => (
            <li key={r.id}>
              <button
                type="button"
                onClick={() => {
                  onPick(r);
                  setOpen(false);
                  setQuery('');
                }}
                className="w-full text-left px-3 py-2.5 hover:bg-sunken focus-visible:bg-sunken"
              >
                <span className="flex items-center gap-2 text-sm font-medium text-ink">
                  <span className="break-all">{r.fullName}</span>
                  {r.private && <PrivateTag />}
                </span>
                <span className="block text-xs text-ink-3 truncate">
                  {[r.language, r.pushedAt && `pushed ${timeAgo(r.pushedAt, now)}`, r.description].filter(Boolean).join(' · ')}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {shown.length > 100 && <p className="mt-2 text-xs text-ink-3">Showing the latest 100. Search to find older ones.</p>}
      {!isNativeApp() && (
        <p className="mt-3 text-sm text-ink-2">
          Not listed?{' '}
          <a href="/api/github/connect?choose=1" target="_blank" rel="noopener" className="text-accent hover:underline">
            Choose what to share on GitHub
          </a>
          {access.accounts.some((a) => a.isOrganization) && (
            <>
              {' '}
              or{' '}
              <a href="/api/github/connect" target="_blank" rel="noopener" className="text-accent hover:underline">
                check again
              </a>
            </>
          )}
          .
        </p>
      )}
    </div>
  );
};

const PrivateTag = () => (
  <span className="inline-flex items-center gap-1 shrink-0 rounded px-1.5 py-0.5 text-xs font-medium bg-warn-soft text-warn">
    <Lock className="w-3 h-3" aria-hidden="true" />
    Private
  </span>
);
