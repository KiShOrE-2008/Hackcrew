import React from 'react';

/** A small count of unread chat messages; nothing when there are none */
export const UnreadBadge: React.FC<{ count: number | undefined }> = ({ count }) =>
  count ? (
    <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-accent px-1.5 text-[0.6875rem] font-semibold tabular-nums text-paper">
      <span aria-hidden="true">{count > 99 ? '99+' : count}</span>
      <span className="sr-only">
        {count} unread {count === 1 ? 'message' : 'messages'}
      </span>
    </span>
  ) : null;
