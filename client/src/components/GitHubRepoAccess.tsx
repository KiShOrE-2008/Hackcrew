import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { GitHubLogo } from '@/components/ProviderLogos';
import { api } from '@/lib/api';
import { isNativeApp } from '@/lib/pwa';
import { GitHubAccess } from '@/lib/types';

// How a round trip to GitHub ended, from ?repos= (see server/src/routes/github.ts)
const RESULTS: Record<string, { ok: boolean; text: string }> = {
  connected: { ok: true, text: 'GitHub is connected. If you came from a project, go back to that tab and pick a repository.' },
  requested: { ok: true, text: 'Your request was sent. Connect again once an owner of the organisation approves it.' },
  cancelled: { ok: false, text: 'Connecting was cancelled. Nothing is shared.' },
  not_configured: { ok: false, text: 'Connecting repositories is not set up on this server yet.' },
  failed: { ok: false, text: 'Connecting GitHub did not complete. Try again.' },
};

/** Which GitHub accounts repositories are shared from, with ways to change or end it. Hidden where it is not set up */
export const GitHubRepoAccess: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [result] = useState(() => RESULTS[searchParams.get('repos') ?? ''] ?? null);
  const [access, setAccess] = useState<GitHubAccess | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    () =>
      api
        .gitHubAccess()
        .then(setAccess)
        .catch((err) => setError(err instanceof Error ? err.message : 'Please try again.')),
    []
  );
  useEffect(() => {
    load();
  }, [load]);

  // The card is below the sign-in settings, so bring the result into view
  const card = useRef<HTMLElement>(null);
  useEffect(() => {
    if (result) card.current?.scrollIntoView({ block: 'center' });
  }, [result, access]);

  // The result is shown once, not again on reload
  useEffect(() => {
    if (!searchParams.has('repos')) return;
    setSearchParams(
      (params) => {
        params.delete('repos');
        return params;
      },
      { replace: true }
    );
  }, [searchParams, setSearchParams]);

  const disconnect = async () => {
    if (!confirm('Stop sharing your repositories? Projects using your private ones will no longer show their commits and pull requests.')) return;
    setBusy(true);
    setError(null);
    try {
      await api.disconnectGitHubRepos();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  if (!access?.available && !result && !error) return null;
  const connected = Boolean(access?.accounts.length);

  return (
    <section ref={card} aria-labelledby="repos-heading" className="bg-surface border border-rule rounded-2xl px-5 py-5">
      <h2 id="repos-heading" className="font-display text-lg font-semibold">
        GitHub repositories
      </h2>
      <p className="mt-2 text-sm text-ink-2">
        Pick your repositories when you make a project, and its commits and pull requests keep themselves up to date. You
        choose which ones to share, and Hackcrew only reads them. This is separate from signing in with GitHub.
      </p>
      {result && (
        <p
          role={result.ok ? 'status' : 'alert'}
          className={`mt-3 px-4 py-3 rounded-lg text-sm ${result.ok ? 'bg-ok-soft text-ok' : 'bg-danger-soft text-danger'}`}
        >
          {result.text}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-3 px-4 py-3 rounded-lg bg-danger-soft text-danger text-sm">
          {error}
        </p>
      )}
      {connected && (
        <ul className="mt-3 text-sm divide-y divide-rule">
          {access!.accounts.map((a) => (
            <li key={a.name} className="flex items-center gap-2 py-2.5 text-ink">
              <GitHubLogo className="w-4 h-4 shrink-0" />
              <span className="break-all">{a.name}</span>
              {a.isOrganization && <span className="text-ink-3">organisation</span>}
            </li>
          ))}
        </ul>
      )}
      {access?.available && (
        <div className="mt-4 flex flex-wrap gap-2">
          {isNativeApp() ? (
            <p className="text-sm text-ink-3">
              {connected ? 'Change what you share' : 'Share repositories'} from the Hackcrew website, then use it in the app.
            </p>
          ) : (
            // Full-page navigations: the server sends the browser to GitHub and back to this page
            <a href={connected ? '/api/github/connect?choose=1' : '/api/github/connect'} className="btn btn-secondary text-sm">
              {connected ? 'Choose repositories' : (
                <>
                  <GitHubLogo />
                  Share repositories
                </>
              )}
            </a>
          )}
          {connected && (
            <button onClick={disconnect} disabled={busy} className="btn btn-ghost text-sm">
              {busy ? 'Disconnecting…' : 'Disconnect'}
            </button>
          )}
        </div>
      )}
      {connected && (
        <p className="mt-3 text-xs text-ink-3">
          Disconnecting stops Hackcrew reading them. To remove the app from GitHub too, open{' '}
          <a href="https://github.com/settings/installations" target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
            your GitHub settings
          </a>
          .
        </p>
      )}
    </section>
  );
};
