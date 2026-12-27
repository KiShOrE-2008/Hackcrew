import React, { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Check, X } from 'lucide-react';
import { api, type CurrentUser } from '@/lib/api';
import { HackathonView } from '@/lib/types';

interface Props {
  hackathons: HackathonView[];
  onAddHackathon: () => void;
}

const hiddenKey = (userId: string) => `hackcrew-guide-hidden:${userId}`;
const isHidden = (userId: string) => {
  try {
    return localStorage.getItem(hiddenKey(userId)) === '1';
  } catch {
    return false;
  }
};

/** The first steps on a new account, ticked off from what the account already has; gone once done or closed */
export const GettingStarted: React.FC<Props> = ({ hackathons, onAddHackathon }) => {
  const [me, setMe] = useState<CurrentUser | null>(() => api.cached.me() ?? null);
  const [hidden, setHidden] = useState(false);
  // null until known, so steps never flash as undone
  const [notified, setNotified] = useState<boolean | null>(null);
  const [sharesRepos, setSharesRepos] = useState<boolean | null>(null);
  const github = me?.hasGithub ? true : sharesRepos;
  const skip = hidden || !me || me.isDemo || isHidden(me.id);

  useEffect(() => {
    if (!me) api.me().then(setMe).catch(() => undefined);
  }, [me]);
  const userId = me?.id;
  const hasGithub = me?.hasGithub;
  useEffect(() => {
    if (skip || !userId) return;
    api
      .pushSettings()
      .then((s) => setNotified(s.devices.length > 0))
      .catch(() => setNotified(false));
    if (!hasGithub)
      api
        .gitHubAccess()
        .then((g) => setSharesRepos(Boolean(g.login)))
        .catch(() => setSharesRepos(false));
  }, [skip, userId, hasGithub]);

  if (skip || notified === null || github === null) return null;
  const first = hackathons[0];
  const steps = [
    { label: 'Add a hackathon', hint: 'Track its deadlines, tasks and submission.', done: hackathons.length > 0, action: onAddHackathon },
    {
      label: 'Invite your team',
      hint: 'Teammates see the same tasks and dates.',
      done: hackathons.some((h) => h.operatives.some((o) => (o.userId && o.userId !== me.id) || o.invitePending)),
      to: first ? `/dashboard/hackathons/${first.id}` : undefined,
    },
    { label: 'Connect GitHub', hint: 'Commits count on your heatmap and can finish cards.', done: github, to: '/profile?section=account' },
    { label: 'Turn on notifications', hint: 'Get reminded before deadlines.', done: notified, to: '/profile?section=notifications' },
  ];
  const done = steps.filter((s) => s.done).length;
  if (done === steps.length) return null;

  const close = () => {
    try {
      localStorage.setItem(hiddenKey(me.id), '1');
    } catch {
      // Hidden until the page is loaded again
    }
    setHidden(true);
  };

  return (
    <section aria-labelledby="guide-heading" className="bg-surface border border-rule rounded-2xl px-5 py-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="guide-heading" className="font-display text-lg font-semibold">
            Getting started
          </h2>
          <p className="text-sm text-ink-2">
            {done} of {steps.length} done
          </p>
        </div>
        <button type="button" onClick={close} className="icon-btn" aria-label="Hide the getting started guide">
          <X className="w-4 h-4" />
        </button>
      </div>
      <ol className="mt-3 grid gap-2 sm:grid-cols-2">
        {steps.map((s) => (
          <li key={s.label} className="flex items-start gap-3 rounded-xl border border-rule px-4 py-3">
            <span
              className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                s.done ? 'border-ok bg-ok text-white' : 'border-rule-strong'
              }`}
              aria-hidden="true"
            >
              {s.done && <Check className="w-3 h-3" strokeWidth={3} />}
            </span>
            <div className="min-w-0 text-sm">
              {s.done ? (
                <p className="text-ink-3 line-through">
                  {s.label}
                  <span className="sr-only"> (done)</span>
                </p>
              ) : s.action ? (
                <button type="button" onClick={s.action} className="tap-area font-medium text-accent hover:underline">
                  {s.label}
                </button>
              ) : s.to ? (
                <Link to={s.to} className="tap-area font-medium text-accent hover:underline">
                  {s.label}
                </Link>
              ) : (
                <p className="font-medium">{s.label}</p>
              )}
              <p className="text-xs text-ink-3">{s.hint}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
};
