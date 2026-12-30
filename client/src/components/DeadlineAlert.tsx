import React, { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Timer } from 'lucide-react';
import type { HackathonView } from '@/lib/types';

const pad = (n: number) => String(n).padStart(2, '0');

/** A running clock for every unfinished hackathon whose deadline is within the last 24 hours */
export const DeadlineAlert: React.FC<{ hackathons: HackathonView[]; link?: boolean }> = ({ hackathons, link }) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const due = hackathons
    .flatMap((h) => {
      if (h.status === 'submitted' || h.status === 'completed' || !h.submissionDeadline) return [];
      const left = Math.floor((Date.parse(h.submissionDeadline) - now) / 1000);
      return left > 0 && left <= 24 * 3600 ? [{ h, left }] : [];
    })
    .sort((a, b) => a.left - b.left);

  return due.map(({ h, left }) => (
    <div
      key={h.id}
      className={`flex flex-wrap items-center gap-x-4 gap-y-1 rounded-2xl px-5 py-3 ${left <= 3 * 3600 ? 'bg-danger-soft text-danger' : 'bg-warn-soft text-warn'}`}
    >
      <Timer className="w-5 h-5 shrink-0" aria-hidden="true" />
      <p className="min-w-0 flex-1 text-sm font-medium break-words">
        {link ? (
          <Link to={`/dashboard/hackathons/${h.id}`} className="tap-area underline">
            {h.title}
          </Link>
        ) : (
          'Submissions close soon'
        )}
      </p>
      <p role="timer" aria-label={`Time left for ${h.title}`} className="font-display text-2xl font-semibold tabular-nums">
        {pad(Math.floor(left / 3600))}:{pad(Math.floor(left / 60) % 60)}:{pad(left % 60)}
      </p>
    </div>
  ));
};
