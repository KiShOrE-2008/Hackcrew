import React, { useState, useEffect, useCallback } from 'react';
import { Search, Plus, Bell, LogOut, User } from 'lucide-react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router';
import { useUnread } from '@/lib/unread';
import { UnreadBadge } from './UnreadBadge';
import { api, type CurrentUser } from '@/lib/api';
import { AppNotification } from '@/lib/types';
import { getInitials } from '@/lib/utils';
import { NotificationDrawer } from './NotificationDrawer';
import { openSearch } from '@/lib/search';
import { InstallButton } from './InstallApp';
import { relinkPush, unlinkPushOnSignOut } from '@/lib/push';

// Re-linking this device's notifications happens once per page load, not on every page
let relinked = false;

interface NavbarProps {
  onAddHackathon?: () => void;
  // Search is only shown on pages that can filter
  searchQuery?: string;
  onSearchChange?: (query: string) => void;
}

/** Three staggered bars — the timeline motif used across the app */
export const Wordmark: React.FC<{ className?: string; compact?: boolean }> = ({ className = '', compact = false }) => (
  <span className={`inline-flex items-center gap-2 ${className}`}>
    <svg width="22" height="18" viewBox="0 0 22 18" aria-hidden="true">
      <rect x="0" y="1" width="12" height="4" rx="2" className="fill-accent" />
      <rect x="5" y="7" width="15" height="4" rx="2" className="fill-ink" />
      <rect x="2" y="13" width="9" height="4" rx="2" className="fill-ink-3" />
    </svg>
    <span className={`font-display font-semibold text-lg tracking-tight text-ink ${compact ? 'max-[22.5rem]:sr-only' : ''}`}>
      Hackcrew
    </span>
  </span>
);

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Hackathons' },
  { to: '/projects', label: 'Projects' },
  { to: '/tasks', label: 'My tasks' },
  { to: '/stats', label: 'Stats' },
  { to: '/friends', label: 'Friends' },
  { to: '/discover', label: 'Discover' },
];

const navClass = ({ isActive }: { isActive: boolean }) =>
  `tap px-3 h-8 inline-flex items-center gap-1.5 rounded-lg text-sm whitespace-nowrap transition-colors ${
    isActive ? 'bg-sunken text-ink font-medium' : 'text-ink-2 hover:text-ink hover:bg-sunken'
  }`;

export const Navbar: React.FC<NavbarProps> = ({ onAddHackathon, searchQuery, onSearchChange }) => {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  // Tapping the tab you are on scrolls back to the top instead of opening the same page again
  const onNavClick = (to: string) => (e: React.MouseEvent) => {
    if (pathname !== to) return;
    e.preventDefault();
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
  };
  // Every page has its own header; starting from what the last page loaded keeps the initials and the
  // notification badge steady between pages instead of popping in after each tap
  const [user, setUser] = useState<CurrentUser | null>(() => api.cached.me() ?? null);
  const [notifications, setNotifications] = useState<AppNotification[]>(() => api.cached.notifications() ?? []);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [verifySent, setVerifySent] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');

  const loadNotifications = useCallback(
    () =>
      api
        .notifications()
        .then(setNotifications)
        .catch(() => {
          // Notifications are optional; the rest of the page still works
        }),
    []
  );

  useEffect(() => {
    const loadUser = () =>
      api
        .me()
        .then((u) => {
          setUser(u);
          if (!relinked) {
            relinked = true;
            relinkPush(u.id);
          }
        })
        .catch(() => {
          // Not signed in; the API redirects to /login when it matters
        });
    loadUser();
    loadNotifications();
    // Deadlines move into the "due soon" window over time, so check again every few minutes
    const timer = setInterval(loadNotifications, 5 * 60 * 1000);
    window.addEventListener('profile-updated', loadUser);
    window.addEventListener('hackathons-changed', loadNotifications);
    return () => {
      clearInterval(timer);
      window.removeEventListener('profile-updated', loadUser);
      window.removeEventListener('hackathons-changed', loadNotifications);
    };
  }, [loadNotifications]);

  // Ctrl+K (or Cmd+K) opens the search over everything
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'k' || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
      e.preventDefault();
      openSearch();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const searchButton = (className: string) => (
    <button
      type="button"
      onClick={openSearch}
      className={`icon-btn ${className}`}
      aria-label="Search everything"
      aria-keyshortcuts="Control+K Meta+K"
      title="Search everything (Ctrl+K)"
    >
      <Search className="w-[18px] h-[18px]" />
    </button>
  );

  // Unread chat messages show on the tab that leads to them
  const chats = useUnread();
  const chatCount = (to: string) => {
    const kind = to === '/dashboard' ? 'hackathon' : to === '/projects' ? 'project' : null;
    return kind ? [...chats.values()].reduce((n, r) => n + (r.kind === kind ? r.count : 0), 0) : 0;
  };

  const unreadCount = notifications.filter((n) => n.unread).length;

  const handleSignOut = async () => {
    // This account's notifications stop on this device; the browser's permission stays for next time
    await unlinkPushOnSignOut();
    relinked = false;
    try {
      await api.logout();
    } catch {
      // Ignored: the session cookie is cleared server-side either way
    }
    navigate('/login', { replace: true });
  };

  // Leaving a demo goes straight to the sign-up form
  const handleLeaveDemo = async () => {
    // This account's notifications stop on this device; the browser's permission stays for next time
    await unlinkPushOnSignOut();
    relinked = false;
    try {
      await api.logout();
    } catch {
      // Ignored
    }
    navigate('/login?mode=signup', { replace: true });
  };

  const handleMarkAllRead = async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, unread: false })));
    try {
      await api.markNotificationsRead();
    } catch {
      loadNotifications();
    }
  };

  const handleResendVerification = async () => {
    setVerifySent('sending');
    try {
      await api.resendVerification();
      setVerifySent('sent');
    } catch {
      setVerifySent('failed');
    }
  };

  const needsVerification = user && !user.isDemo && !user.emailVerified;

  // In the header row from 640px; on a row of its own on phones, and on small laptops where the row is full of links
  const searchBox = (className: string) => (
    <label
      className={`${className} min-w-0 items-center gap-2 bg-surface border border-rule rounded-lg px-3 h-9 tap focus-within:border-accent focus-within:ring-3 focus-within:ring-accent-soft transition`}
    >
      <Search className="w-4 h-4 text-ink-3 shrink-0" aria-hidden="true" />
      <span className="sr-only">Search hackathons</span>
      <input
        type="search"
        value={searchQuery ?? ''}
        onChange={(e) => onSearchChange?.(e.target.value)}
        placeholder="Search by name, team or track"
        className="self-stretch bg-transparent w-full min-w-0 text-base sm:text-sm text-ink placeholder:text-ink-3 focus:outline-none"
      />
    </label>
  );

  return (
    <>
      <header className="sticky top-0 z-40 bg-paper/90 backdrop-blur border-b border-rule">
        <div className="max-w-6xl 2xl:max-w-7xl mx-auto h-16 px-4 sm:px-6 flex items-center gap-3 sm:gap-5">
          <Link to="/dashboard" className="tap-area shrink-0 rounded-md">
            {/* On the narrowest phones (under 360px) the header buttons need the room the name takes */}
            <Wordmark compact={Boolean(onAddHackathon)} />
          </Link>

          {/* The links share the top row only where there is room for them, the search and the buttons (1024px+) */}
          <nav aria-label="Main" className="hidden lg:flex items-center gap-1">
            {[...NAV_ITEMS, ...(user?.isAdmin ? [{ to: '/admin', label: 'Admin' }] : [])].map((item) => (
              <NavLink key={item.to} to={item.to} className={navClass} end={item.to !== '/projects'} onClick={onNavClick(item.to)}>
                {item.label}
                <UnreadBadge count={chatCount(item.to)} />
              </NavLink>
            ))}
          </nav>

          {onSearchChange && searchBox('hidden sm:flex lg:hidden xl:flex flex-1 max-w-sm')}

          <div className="ml-auto flex items-center gap-1 sm:gap-2 shrink-0">
            {searchButton('hidden lg:inline-flex')}
            <InstallButton />
            <button
              onClick={() => {
                setDrawerOpen(true);
                loadNotifications();
              }}
              className="icon-btn relative"
              aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
            >
              <Bell className="w-[18px] h-[18px]" />
              {unreadCount > 0 && (
                <span className="absolute top-1 right-1 min-w-4.5 h-4.5 px-1 rounded-full bg-danger text-xs font-semibold leading-4.5 text-white text-center">
                  {unreadCount}
                </span>
              )}
            </button>

            {onAddHackathon && (
              <button onClick={onAddHackathon} className="btn btn-primary" aria-label="Add hackathon">
                <Plus className="w-4 h-4" />
                <span className="hidden sm:inline">Add hackathon</span>
              </button>
            )}

            <div className="flex items-center gap-1 sm:pl-3 sm:ml-1 sm:border-l border-rule">
              <Link
                to="/profile"
                className="tap-area flex w-8 h-8 rounded-full bg-sunken text-ink-2 text-xs font-semibold items-center justify-center hover:bg-accent-soft hover:text-accent transition-colors"
                title={user?.username ? `Your profile (@${user.username})` : 'Your profile'}
                aria-label="Your profile"
              >
                {user ? getInitials(user.name || user.email) : <User className="w-4 h-4" />}
              </Link>
              <button onClick={handleSignOut} className="icon-btn" aria-label="Sign out" title="Sign out">
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {onSearchChange && <div className="sm:hidden lg:block xl:hidden px-4 sm:px-6 pb-2.5">{searchBox('flex w-full')}</div>}

        {/* Phones and tablets: the main links get their own row */}
        <nav aria-label="Main" className="lg:hidden border-t border-rule">
          <div className="max-w-6xl 2xl:max-w-7xl mx-auto px-4 py-1.5 flex gap-1 overflow-x-auto">
            {searchButton('shrink-0')}
            {[...NAV_ITEMS, ...(user?.isAdmin ? [{ to: '/admin', label: 'Admin' }] : [])].map((item) => (
              <NavLink key={item.to} to={item.to} className={navClass} end={item.to !== '/projects'} onClick={onNavClick(item.to)}>
                {item.label}
                <UnreadBadge count={chatCount(item.to)} />
              </NavLink>
            ))}
          </div>
        </nav>

        {user?.isDemo && (
          <div className="bg-highlight text-highlight-ink border-t border-rule">
            <div className="max-w-6xl 2xl:max-w-7xl mx-auto px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
              <p>
                <span className="font-semibold">You are using a demo account.</span> Feel free to change anything;
                it is deleted after 24 hours.
              </p>
              <button onClick={handleLeaveDemo} className="tap-area font-semibold underline underline-offset-2 cursor-pointer">
                Create your own account
              </button>
            </div>
          </div>
        )}

        {needsVerification && (
          <div className="bg-accent-soft text-ink border-t border-rule">
            <div className="max-w-6xl 2xl:max-w-7xl mx-auto px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
              <p>
                <span className="font-semibold">Confirm your email address.</span> We sent a link to <span className="wrap-anywhere">{user.email}</span> so
                you can reset your password if you ever forget it.
              </p>
              {verifySent === 'sent' ? (
                <span className="font-medium">New link sent. Check your inbox.</span>
              ) : verifySent === 'failed' ? (
                <span className="font-medium">A link was sent recently. Try again in an hour.</span>
              ) : (
                <button
                  onClick={handleResendVerification}
                  disabled={verifySent === 'sending'}
                  className="font-semibold underline underline-offset-2 cursor-pointer"
                >
                  {verifySent === 'sending' ? 'Sending…' : 'Send the link again'}
                </button>
              )}
            </div>
          </div>
        )}

      </header>

      {/* Outside the header: its backdrop blur would otherwise confine the fixed drawer to the header's box */}
      <NotificationDrawer
        isOpen={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        notifications={notifications}
        onMarkAllRead={handleMarkAllRead}
        canEmail={Boolean(user && !user.isDemo)}
      />
    </>
  );
};
