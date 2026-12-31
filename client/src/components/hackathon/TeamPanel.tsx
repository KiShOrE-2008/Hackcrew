import React from 'react';
import { LogOut, UserMinus } from 'lucide-react';
import { HackathonView, PersonSummary } from '@/lib/types';
import { getInitials } from '@/lib/utils';
import { JoinCode } from './JoinCode';
import { AddTeammate } from './AddTeammate';
import { Menu } from '@/components/ui/Menu';

const ROLES = ['Developer', 'Frontend lead', 'Backend lead', 'AI / ML', 'Designer', 'Pitch lead'];

interface Props {
  hackathon: HackathonView;
  currentUserId: string | null;
  canEmail: boolean;
  onInvite: (email: string, role: string) => Promise<boolean>;
  onInviteFriend: (friend: PersonSummary, role: string) => Promise<boolean>;
  onInviteByUsername: (username: string, role: string) => Promise<boolean>;
  onRemove: (operativeId: string) => void;
  onRoleChange: (operativeId: string, role: string) => void;
}

export const TeamPanel: React.FC<Props> = ({
  hackathon,
  currentUserId,
  canEmail,
  onInvite,
  onInviteFriend,
  onInviteByUsername,
  onRemove,
  onRoleChange,
}) => {
  // Everyone joins as a developer; the lead changes it on their row
  const role = ROLES[0];
  const isOwner = hackathon.role !== 'member';

  return (
    <section aria-labelledby="team-heading" className="bg-surface border border-rule rounded-2xl">
      <div className="flex items-baseline justify-between px-5 pt-5 pb-3">
        <h2 id="team-heading" tabIndex={-1} className="outline-none font-display text-lg font-semibold">
          Team
        </h2>
        <span className="text-sm text-ink-3">{hackathon.operatives.length === 1 ? '1 person' : `${hackathon.operatives.length} people`}</span>
      </div>
      <ul className="divide-y divide-rule border-y border-rule">
        {hackathon.operatives.map((op) => {
          const isMe = Boolean(currentUserId && op.userId === currentUserId);
          // The creator is listed as op-<their user id> and cannot be removed
          const isLead = op.id === `op-${op.userId}`;
          return (
            <li key={op.id} className="flex items-center gap-3 px-5 py-3">
              <span className="w-9 h-9 rounded-full bg-accent-soft text-accent text-xs font-semibold flex items-center justify-center shrink-0">
                {getInitials(op.name)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium truncate">
                  {op.name}
                  {isMe && <span className="text-ink-3 font-normal"> (you)</span>}
                </p>
                <p className="text-xs text-ink-3 truncate">
                  {op.username && <span className="text-ink-2">@{op.username}</span>}
                  {[isOwner ? '' : op.role, op.email].filter(Boolean).map((part, i) => (i > 0 || op.username ? `, ${part}` : part))}
                </p>
                {isOwner && (
                  <Menu
                    id={`role-${op.id}`}
                    label={`Role of ${op.name}`}
                    value={op.role}
                    onChange={(next) => onRoleChange(op.id, next)}
                    options={[...new Set([op.role, ...ROLES])].map((r) => ({ value: r, label: r }))}
                    className="tap mt-0.5 max-w-full rounded-md text-xs text-ink-2 bg-transparent hover:text-ink"
                    bare
                  />
                )}
              </div>
              {op.invitePending && op.awaitingFriend ? (
                <span
                  className="text-xs px-2 py-0.5 rounded-md bg-sunken text-ink-2 shrink-0"
                  title="They get the team invite once they accept your friend request"
                >
                  Friend request sent
                </span>
              ) : op.invitePending ? (
                <span className="text-xs px-2 py-0.5 rounded-md bg-warn-soft text-warn shrink-0" title="Invited, has not joined yet">
                  Invited
                </span>
              ) : op.userId ? (
                <span className="text-xs px-2 py-0.5 rounded-md bg-ok-soft text-ok shrink-0" title="Has a Hackcrew account on this team">
                  Joined
                </span>
              ) : null}
              {isMe && !isOwner ? (
                <button
                  onClick={() => onRemove(op.id)}
                  className="icon-btn w-8 h-8 hover:text-danger"
                  aria-label="Leave this team"
                  title="Leave this team"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              ) : (
                isOwner &&
                !isLead && (
                  <button
                    onClick={() => onRemove(op.id)}
                    className="icon-btn w-8 h-8 hover:text-danger"
                    aria-label={`Remove ${op.name} from the team`}
                    title="Remove from team"
                  >
                    <UserMinus className="w-4 h-4" />
                  </button>
                )
              )}
            </li>
          );
        })}
      </ul>

      {isOwner ? (
        <div className="px-5 py-4 space-y-4">
          <AddTeammate
            currentUserId={currentUserId}
            canInvite={canEmail}
            excludeIds={hackathon.operatives.flatMap((o) => [o.userId, o.invitedUserId].filter((v): v is string => Boolean(v)))}
            onFriend={(friend) => onInviteFriend(friend, role)}
            onUsername={(username) => onInviteByUsername(username, role)}
            onEmail={(email) => onInvite(email, role)}
          />
          {canEmail && <JoinCode hackathon={hackathon} />}
        </div>
      ) : (
        <p className="px-5 py-4 text-xs text-ink-3">Only the person who added this hackathon can invite or remove teammates.</p>
      )}
    </section>
  );
};
