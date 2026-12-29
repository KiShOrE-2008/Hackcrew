import React, { useEffect, useState } from 'react';
import { api, type CurrentUser } from '@/lib/api';
import { HackathonView } from '@/lib/types';
import { StepList } from './StepList';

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
    { label: 'Connect GitHub', hint: 'Commits count on your heatmap and can finish cards.', done: github, to: '/profile?section=security' },
    { label: 'Turn on notifications', hint: 'Get reminded before deadlines.', done: notified, to: '/profile?section=notifications' },
  ];
  if (steps.every((s) => s.done)) return null;

  const close = () => {
    try {
      localStorage.setItem(hiddenKey(me.id), '1');
    } catch {
      // Hidden until the page is loaded again
    }
    setHidden(true);
  };

  return (
    <StepList id="guide-heading" title="Getting started" steps={steps} closeLabel="Hide the getting started guide" onClose={close} />
  );
};
