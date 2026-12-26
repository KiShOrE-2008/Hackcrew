import { ProfileActivity, ProfileHackathon } from './types';

export type BadgeIcon = 'start' | 'hackathons' | 'submit' | 'win' | 'streak' | 'commit' | 'task';

export interface Badge {
  id: string;
  label: string;
  // How it was earned, for the tooltip and screen readers
  hint: string;
  icon: BadgeIcon;
}

interface Stats {
  hackathons: number;
  submitted: number;
  wins: number;
  longestStreak: number;
  commits: number;
  tasks: number;
}

/** Each badge with the number it counts and the amount that earns it; easier ones first within a group */
const LADDER: { badge: Badge; count: (s: Stats) => number; need: number }[] = [
  { badge: { id: 'first-hackathon', label: 'First hackathon', hint: 'Took part in a hackathon', icon: 'start' }, count: (s) => s.hackathons, need: 1 },
  { badge: { id: 'hackathons-5', label: '5 hackathons', hint: 'Took part in 5 hackathons', icon: 'hackathons' }, count: (s) => s.hackathons, need: 5 },
  { badge: { id: 'hackathons-10', label: '10 hackathons', hint: 'Took part in 10 hackathons', icon: 'hackathons' }, count: (s) => s.hackathons, need: 10 },
  { badge: { id: 'first-submission', label: 'Shipped', hint: 'Submitted a project', icon: 'submit' }, count: (s) => s.submitted, need: 1 },
  { badge: { id: 'first-win', label: 'First win', hint: 'Won a hackathon', icon: 'win' }, count: (s) => s.wins, need: 1 },
  { badge: { id: 'wins-3', label: '3 wins', hint: 'Won 3 hackathons', icon: 'win' }, count: (s) => s.wins, need: 3 },
  { badge: { id: 'streak-7', label: '7-day streak', hint: 'Worked 7 days in a row', icon: 'streak' }, count: (s) => s.longestStreak, need: 7 },
  { badge: { id: 'streak-30', label: '30-day streak', hint: 'Worked 30 days in a row', icon: 'streak' }, count: (s) => s.longestStreak, need: 30 },
  { badge: { id: 'tasks-50', label: '50 tasks', hint: 'Ticked off 50 hackathon tasks', icon: 'task' }, count: (s) => s.tasks, need: 50 },
  { badge: { id: 'commits-100', label: '100 commits', hint: 'Pushed 100 commits to project repositories', icon: 'commit' }, count: (s) => s.commits, need: 100 },
];

/** The badges earned, and the closest one still to earn with how far along it is */
export function profileBadges(hackathons: Omit<ProfileHackathon, 'hidden'>[], activity: ProfileActivity[], longestStreak: number) {
  const stats: Stats = {
    hackathons: hackathons.length,
    submitted: hackathons.filter((h) => h.submittedAt).length,
    wins: hackathons.filter((h) => h.result.outcome === 'winner').length,
    longestStreak,
    commits: activity.filter((a) => a.kind === 'commit').length,
    tasks: activity.filter((a) => a.kind === 'task').length,
  };
  const earned = LADDER.filter((l) => l.count(stats) >= l.need).map((l) => l.badge);
  const next = LADDER.filter((l) => l.count(stats) < l.need)
    .map((l) => ({ badge: l.badge, have: l.count(stats), need: l.need }))
    .sort((a, b) => b.have / b.need - a.have / a.need)[0];
  return { earned, next: next ?? null };
}
