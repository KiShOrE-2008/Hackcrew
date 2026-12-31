import React, { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Mail, Search, UserPlus } from 'lucide-react';
import { api } from '@/lib/api';
import { PersonSummary } from '@/lib/types';
import { getInitials } from '@/lib/utils';
import { Spinner } from '@/components/Loading';

interface Props {
  // Accounts already on the team or invited, so they are not offered again
  excludeIds: string[];
  currentUserId: string | null;
  // Demo accounts can only list a teammate by email
  canInvite: boolean;
  onFriend: (friend: PersonSummary) => Promise<boolean>;
  onUsername: (username: string) => Promise<boolean>;
  onEmail: (email: string) => Promise<boolean>;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** One box for every way of adding someone: a friend's name, anyone's @username, or an email address */
export const AddTeammate: React.FC<Props> = ({ excludeIds, currentUserId, canInvite, onFriend, onUsername, onEmail }) => {
  const [value, setValue] = useState('');
  const [friends, setFriends] = useState<PersonSummary[] | null>(null);
  const [found, setFound] = useState<PersonSummary[]>([]);
  // What is being added: a username or an email address
  const [adding, setAdding] = useState<string | null>(null);

  useEffect(() => {
    if (!canInvite) return;
    api
      .friends()
      .then((o) => setFriends(o.friends))
      .catch(() => setFriends([]));
  }, [canInvite]);

  const typed = value.trim();
  const email = EMAIL.test(typed) ? typed : null;
  const query = typed.replace(/^@/, '').toLowerCase();
  const username = /^[a-z0-9-]+$/.test(query) ? query : null;

  // Search everyone by username once two characters are typed, after a short pause
  useEffect(() => {
    if (!canInvite || !username || username.length < 2) return;
    const timer = setTimeout(() => {
      api
        .searchPeople(username)
        .then(setFound)
        .catch(() => setFound([]));
    }, 250);
    return () => clearTimeout(timer);
  }, [canInvite, username]);

  const excluded = new Set([...excludeIds, ...(currentUserId ? [currentUserId] : [])]);
  const friendIds = new Set((friends ?? []).map((f) => f.userId));
  const matching = (friends ?? []).filter((f) => !excluded.has(f.userId) && (f.username.startsWith(query) || f.name.toLowerCase().includes(query)));
  const others = username && username.length >= 2 ? found.filter((p) => p.username.startsWith(username) && !excluded.has(p.userId) && !friendIds.has(p.userId)) : [];
  const people = email ? [] : [...matching, ...others];

  const run = async (key: string, add: () => Promise<boolean>) => {
    setAdding(key);
    if (await add()) setValue('');
    setAdding(null);
  };
  const add = (p: PersonSummary) => run(p.username, () => (friendIds.has(p.userId) ? onFriend(p) : onUsername(p.username)));

  // Enter adds what was typed, or the only person it matches
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (adding !== null || !typed) return;
    if (email) return void run(email, () => onEmail(email));
    if (!canInvite) return;
    const exact = people.find((p) => p.username === query) ?? (people.length === 1 ? people[0] : null);
    if (exact) void add(exact);
    else if (username) void run(username, () => onUsername(username));
  };

  return (
    <form onSubmit={submit}>
      <label htmlFor="add-teammate" className="field-label">
        Add teammates
      </label>
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-3 pointer-events-none" aria-hidden="true" />
        <input
          id="add-teammate"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={canInvite ? 'Name, @username or email' : 'name@example.com'}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          className="field pl-9"
        />
      </div>

      {email && (
        <button type="submit" disabled={adding !== null} className="btn btn-primary w-full mt-2">
          <Mail className="h-4 w-4" />
          <span className="truncate">{adding === email ? 'Inviting…' : `Invite ${email}`}</span>
        </button>
      )}

      {canInvite && friends === null && <Spinner className="mt-2 w-3.5 h-3.5" label="Loading your friends…" />}

      {people.length > 0 && (
        <ul className="mt-2 max-h-64 space-y-1.5 overflow-y-auto" aria-label="People to add">
          {people.map((p) => {
            const friend = friendIds.has(p.userId);
            return (
              <li key={p.userId} className="flex items-center gap-2">
                <span className="w-8 h-8 rounded-full bg-sunken text-ink-2 text-xs font-semibold flex items-center justify-center shrink-0" aria-hidden="true">
                  {getInitials(p.name)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm truncate">{p.name}</span>
                  <span className="block text-xs text-ink-3 truncate">@{p.username}</span>
                </span>
                <button
                  type="button"
                  onClick={() => add(p)}
                  disabled={adding !== null}
                  className="btn btn-secondary text-sm py-1"
                  aria-label={friend ? `Add ${p.name}` : `Send ${p.name} a friend request and team invite`}
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  {adding === p.username ? 'Adding…' : friend ? 'Add' : 'Send request'}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <p className="mt-2 text-xs text-ink-3" role="status">
        {!canInvite ? (
          'Demo accounts can list teammates by email, but cannot send invite emails.'
        ) : typed && !email && people.length === 0 ? (
          'No one found. Try their exact @username or their email address.'
        ) : !typed && friends && people.length === 0 ? (
          <>
            {friends.length === 0 ? 'No friends yet. ' : 'All your friends are on this team. '}
            Type a username or email, or{' '}
            <Link to="/friends" className="text-accent hover:underline">
              add friends
            </Link>
            .
          </>
        ) : (
          'They join once they accept, and can then see and edit this hackathon.'
        )}
      </p>
    </form>
  );
};
