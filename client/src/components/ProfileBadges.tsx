import React, { useMemo, useState } from 'react';
import { CheckCheck, Flag, Flame, GitCommitHorizontal, Layers, Rocket, Trophy, type LucideIcon } from 'lucide-react';
import { ProfileActivity, ProfileHackathon } from '@/lib/types';
import { profileBadges, type BadgeIcon } from '@/lib/badges';
import { heatStreaks } from '@/lib/heatmap';

const ICONS: Record<BadgeIcon, LucideIcon> = {
  start: Flag,
  hackathons: Layers,
  submit: Rocket,
  win: Trophy,
  streak: Flame,
  commit: GitCommitHorizontal,
  task: CheckCheck,
};

interface Props {
  hackathons: ProfileHackathon[];
  activity: ProfileActivity[];
  // Your own profile also says which badge is next
  showNext?: boolean;
}

/** Milestones reached, worked out from the hackathons and activity the profile already shows */
export const ProfileBadges: React.FC<Props> = ({ hackathons, activity, showNext }) => {
  const [today] = useState(() => new Date());
  const { earned, next } = useMemo(
    () => profileBadges(hackathons, activity, heatStreaks(hackathons, activity, today).longest),
    [hackathons, activity, today]
  );
  if (!earned.length && !(showNext && next)) return null;
  return (
    <div className="mt-4 border-t border-rule pt-4">
      <h3 className="text-sm font-medium text-ink-2">Badges</h3>
      {earned.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-2">
          {earned.map((b) => {
            const Icon = ICONS[b.icon];
            return (
              <li
                key={b.id}
                title={b.hint}
                className={`flex items-center gap-1.5 rounded-full border border-rule px-2.5 py-1 text-xs font-medium ${
                  b.icon === 'win' ? 'bg-warn-soft text-warn' : b.icon === 'submit' ? 'bg-ok-soft text-ok' : 'bg-sunken text-ink'
                }`}
              >
                <Icon size={13} aria-hidden="true" />
                {b.label}
                <span className="sr-only">: {b.hint}</span>
              </li>
            );
          })}
        </ul>
      )}
      {showNext && next && (
        <p className="mt-2 text-xs text-ink-3">
          Next: {next.badge.label} ({next.have} of {next.need})
        </p>
      )}
    </div>
  );
};
