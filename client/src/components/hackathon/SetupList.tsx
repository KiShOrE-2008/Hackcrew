import React, { useState } from 'react';
import { StepList } from '@/components/StepList';
import type { HackathonFormTab } from '@/components/HackathonFormModal';
import { problemStatementOf } from '@/lib/hackathon';
import { HackathonView } from '@/lib/types';

interface Props {
  hackathon: HackathonView;
  // Only a team lead with a regular account can invite people
  canInvite: boolean;
  onEdit: (tab: HackathonFormTab) => void;
}

const hiddenKey = (id: string) => `hackcrew-setup-hidden:${id}`;
const wasHidden = (id: string) => {
  try {
    return localStorage.getItem(hiddenKey(id)) === '1';
  } catch {
    return false;
  }
};

/** What the short "Add a hackathon" form leaves for later; gone once everything is there, or when closed */
export const SetupList: React.FC<Props> = ({ hackathon, canInvite, onEdit }) => {
  const [hidden, setHidden] = useState(() => wasHidden(hackathon.id));
  const steps = [
    {
      label: 'Set the submission deadline',
      hint: 'You get reminders before it, and a countdown.',
      done: Boolean(hackathon.submissionDeadline),
      action: () => onEdit('dates'),
    },
    {
      label: 'Add the problem statement',
      hint: 'Your team reads it here, and tasks are suggested from it.',
      done: Boolean(problemStatementOf(hackathon)),
      action: () => onEdit('problem'),
    },
    ...(canInvite
      ? [
          {
            label: 'Invite your team',
            hint: 'With a QR code, a link, a username or an email.',
            done: hackathon.operatives.length > 1,
            action: () => {
              const heading = document.getElementById('team-heading');
              const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
              heading?.scrollIntoView({ block: 'center', behavior: reduceMotion ? 'auto' : 'smooth' });
              heading?.focus({ preventScroll: true });
            },
          },
        ]
      : []),
    {
      label: 'Add the event website',
      hint: 'So the rules are one tap away for everyone.',
      done: Boolean(hackathon.websiteLink),
      action: () => onEdit('basics'),
    },
  ];
  if (hidden || steps.every((s) => s.done)) return null;

  const close = () => {
    try {
      localStorage.setItem(hiddenKey(hackathon.id), '1');
    } catch {
      // Hidden until the page is loaded again
    }
    setHidden(true);
  };
  return <StepList id="setup-heading" title="Finish setting up" steps={steps} closeLabel="Hide the setup list" onClose={close} />;
};
