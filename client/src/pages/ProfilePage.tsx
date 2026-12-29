import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { ArrowLeft, Bell, Check, Copy, Download, ExternalLink, Globe, KeyRound, Link2, LogOut, ShieldCheck, Smartphone, Trash2, UserRound, type LucideIcon } from 'lucide-react';
import { Navbar } from '@/components/Navbar';
import { ErrorScreen } from '@/components/ErrorScreen';
import { PageSkeleton } from '@/components/Loading';
import { ToastContainer } from '@/components/ToastContainer';
import { ProfileShowcase, type ShowcaseSection } from '@/components/ProfileShowcase';
import { ProfileLinks } from '@/components/ProfileLinks';
import { NotificationSettings } from '@/components/NotificationSettings';
import { GitHubRepoAccess } from '@/components/GitHubRepoAccess';
import { AndroidDownload } from '@/components/AndroidDownload';
import { CalendarSubscription } from '@/components/CalendarSubscription';
import { GitHubLogo, GoogleLogo } from '@/components/ProviderLogos';
import { api, type CurrentUser } from '@/lib/api';
import { isNativeApp } from '@/lib/pwa';
import { ProfileSettings, ToastMessage } from '@/lib/types';
import { cleanUsernameInput, formatDate, generateId, getInitials } from '@/lib/utils';

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : 'Please try again.');

type Provider = 'google' | 'github';
const PROVIDER_NAMES: Record<Provider, string> = { google: 'Google', github: 'GitHub' };

// Results of the Connect Google / Connect GitHub round trip arrive as ?google=connected, ?github=connected or ?error=...
const LINK_ERRORS: Record<string, string> = {
  google_not_configured:
    'Google sign-in is not set up on this server yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to the server environment.',
  google_in_use: 'That Google account is already connected to a different Hackcrew account.',
  google_already_connected: 'This account is already connected to another Google account. Disconnect it first.',
  google_unverified: 'That Google account has no verified email address, so it cannot be connected.',
  google_failed: 'Connecting Google did not complete. Try again.',
  github_not_configured:
    'GitHub sign-in is not set up on this server yet. Add GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET to the server environment.',
  github_in_use: 'That GitHub account is already connected to a different Hackcrew account.',
  github_already_connected: 'This account is already connected to another GitHub account. Disconnect it first.',
  github_unverified: 'That GitHub account has no verified primary email address, so it cannot be connected.',
  github_failed: 'Connecting GitHub did not complete. Try again.',
};

type Section = 'overview' | 'links' | 'public' | 'notifications' | 'security' | 'data' | 'danger';

const SECTIONS: { id: Section; label: string; icon: LucideIcon }[] = [
  { id: 'overview', label: 'Overview', icon: UserRound },
  { id: 'links', label: 'Links', icon: Link2 },
  { id: 'public', label: 'Public profile', icon: Globe },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'security', label: 'Security', icon: ShieldCheck },
  { id: 'data', label: 'App and data', icon: Smartphone },
  { id: 'danger', label: 'Delete account', icon: Trash2 },
];

// The parts of the profile showcase each section shows (none for the rest)
const SHOWCASE_PART: Record<Section, ShowcaseSection | null> = {
  overview: 'activity',
  links: 'links',
  public: 'public',
  notifications: null,
  security: null,
  data: null,
  danger: null,
};

const isSection = (v: string | null): v is Section => SECTIONS.some((s) => s.id === v);

/** The left column: who you are, your public profile at a glance, a few numbers and your links */
function ProfileCard({
  user,
  profile,
  onToast,
}: {
  user: CurrentUser;
  profile: ProfileSettings | null;
  onToast: (title: string, message: string, type?: ToastMessage['type']) => void;
}) {
  const publicUrl = profile?.isPublic ? `${window.location.origin}/u/${profile.handle}` : '';
  const stats = profile
    ? [
        { label: 'Hackathons', value: profile.hackathons.length },
        { label: 'Wins', value: profile.hackathons.filter((h) => h.result.outcome === 'winner').length },
        { label: 'Projects', value: profile.projects.length },
      ]
    : null;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(publicUrl);
      onToast('Link copied', publicUrl);
    } catch {
      onToast('Copy this link', publicUrl, 'info');
    }
  };

  return (
    <section aria-label="Your profile" className="bg-surface border border-rule rounded-2xl p-5">
      <div className="flex lg:flex-col items-center lg:items-start gap-4">
        <span className="w-14 h-14 lg:w-16 lg:h-16 rounded-full bg-accent-soft text-accent text-lg lg:text-xl font-semibold flex items-center justify-center shrink-0">
          {getInitials(user.name)}
        </span>
        {/* The width keeps long names and addresses inside the card where it stacks */}
        <div className="min-w-0 lg:w-full">
          <h1 className="font-display text-2xl lg:text-[1.625rem] font-semibold tracking-tight truncate">{user.name}</h1>
          {user.username && <p className="text-sm text-ink truncate">@{user.username}</p>}
          <p className="text-sm text-ink-2 wrap-anywhere">{user.isDemo ? 'demo account' : user.email}</p>
        </div>
      </div>

      {profile?.bio && <p className="mt-4 text-sm text-ink-2 leading-relaxed">{profile.bio}</p>}

      {stats ? (
        <dl className="mt-5 grid grid-cols-3 gap-2 text-center">
          {stats.map((st) => (
            <div key={st.label} className="rounded-xl bg-sunken px-2 py-2.5">
              <dt className="text-xs text-ink-3">{st.label}</dt>
              <dd className="mt-0.5 font-display text-xl font-semibold tabular-nums">{st.value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <div className="mt-5 grid grid-cols-3 gap-2" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="skeleton h-[3.75rem] rounded-xl" />
          ))}
        </div>
      )}

      {profile && (
        <div className="mt-5 pt-4 border-t border-rule">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm text-ink-2">Public profile</span>
            <span className={`text-xs font-semibold rounded-full px-2 py-0.5 ${profile.isPublic ? 'bg-ok-soft text-ok' : 'bg-sunken text-ink-3'}`}>
              {profile.isPublic ? 'Public' : 'Private'}
            </span>
          </div>
          {profile.isPublic && (
            <div className="mt-3 flex gap-2">
              <button type="button" onClick={copyLink} className="btn btn-secondary flex-1 text-sm">
                <Copy className="w-4 h-4" />
                Copy link
              </button>
              <Link to={`/u/${profile.handle}`} className="btn btn-secondary flex-1 text-sm">
                <ExternalLink className="w-4 h-4" />
                View
              </Link>
            </div>
          )}
        </div>
      )}

      {profile && Object.keys(profile.links).length > 0 && (
        <div className="mt-4">
          <ProfileLinks links={profile.links} />
        </div>
      )}

    </section>
  );
}

export default function ProfilePage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  // The message from a Connect round trip, shown under the sign-in list
  const [linkNotice] = useState<{ provider: Provider; ok: boolean; text: string } | null>(() => {
    for (const provider of ['google', 'github'] as const) {
      if (searchParams.get(provider) === 'connected')
        return { provider, ok: true, text: `${PROVIDER_NAMES[provider]} is now connected to your account.` };
    }
    const code = searchParams.get('error');
    if (!code) return null;
    const provider: Provider = code.startsWith('github_') ? 'github' : 'google';
    return { provider, ok: false, text: LINK_ERRORS[code] ?? `Connecting ${PROVIDER_NAMES[provider]} failed. Try again.` };
  });
  // ?section= keeps the chosen section on reload and in links; a Connect round trip lands on Security
  // 'account' is the old name of Security, still in older links
  const asked = searchParams.get('section');
  const requested = asked === 'account' ? 'security' : asked;
  const section: Section = isSection(requested)
    ? requested
    : searchParams.get('google') || searchParams.get('github') || searchParams.get('error')
      ? 'security'
      : 'overview';
  const showSection = (id: Section) =>
    setSearchParams(
      (params) => {
        params.set('section', id);
        params.delete('google');
        params.delete('github');
        params.delete('error');
        return params;
      },
      { replace: true }
    );
  const [profile, setProfile] = useState<ProfileSettings | null>(null);
  const [disconnecting, setDisconnecting] = useState<Provider | null>(null);
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [savingName, setSavingName] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [savingPassword, setSavingPassword] = useState(false);
  const [sendingLink, setSendingLink] = useState(false);
  const [linkSent, setLinkSent] = useState(false);

  const [confirmText, setConfirmText] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    api
      .me()
      .then((u) => {
        setUser(u);
        setName(u.name);
        setUsername(u.username ?? '');
      })
      .catch(setLoadError);
  }, [reloadKey]);

  // Drop the one-time ?google / ?github / ?error parameters so a reload doesn't show the message again,
  // staying on Security, where the message is shown
  useEffect(() => {
    if (searchParams.has('google') || searchParams.has('github') || searchParams.has('error'))
      setSearchParams({ section: 'security' }, { replace: true });
  }, [searchParams, setSearchParams]);

  // No current password to check, so the password is set from a link only the owner of the inbox gets
  const handleSendPasswordLink = async () => {
    if (!user) return;
    setSendingLink(true);
    setPasswordError(null);
    try {
      await api.forgotPassword(user.email);
      setLinkSent(true);
    } catch (err) {
      setPasswordError(errorMessage(err));
    } finally {
      setSendingLink(false);
    }
  };

  const handleDisconnect = async (provider: Provider) => {
    if (!user) return;
    const name = PROVIDER_NAMES[provider];
    const remaining = [user.hasPassword && 'your email and password', provider === 'google' ? user.hasGithub && 'GitHub' : user.hasGoogle && 'Google']
      .filter(Boolean)
      .join(' or ');
    if (!confirm(`Disconnect ${name}? You will sign in with ${remaining} from now on.`)) return;
    setDisconnecting(provider);
    try {
      setUser(await api.disconnectProvider(provider));
      addToast(`${name} disconnected`, `Sign in with ${remaining} from now on.`);
    } catch (err) {
      addToast(`Could not disconnect ${name}`, errorMessage(err), 'alert');
    } finally {
      setDisconnecting(null);
    }
  };

  const addToast = (title: string, message: string, type: ToastMessage['type'] = 'success') => {
    const id = `toast-${generateId()}`;
    setToasts((prev) => [...prev, { id, title, message, type }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4000);
  };

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingName(true);
    try {
      const changes = {
        ...(name.trim() !== user?.name ? { name: name.trim() } : {}),
        ...(username !== (user?.username ?? '') ? { username } : {}),
      };
      const updated = await api.updateProfile(changes);
      const renamed = changes.username !== undefined;
      setUser(updated);
      setName(updated.name);
      setUsername(updated.username ?? '');
      // Lets the header and public profile section refresh without a reload
      window.dispatchEvent(new Event('profile-updated'));
      addToast(
        'Changes saved',
        renamed
          ? `Your username is now @${updated.username}. Use it to sign in${updated.isDemo ? '' : '; your public profile link changed too'}.`
          : `You now appear as ${updated.name}.`
      );
    } catch (err) {
      addToast('Could not save', errorMessage(err), 'alert');
    } finally {
      setSavingName(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    setSavingPassword(true);
    try {
      await api.changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      addToast('Password changed', 'Other devices have been signed out. This one stays signed in.');
    } catch (err) {
      setPasswordError(errorMessage(err));
    } finally {
      setSavingPassword(false);
    }
  };

  const handleSignOutEverywhere = async () => {
    if (!confirm('Sign out of Hackcrew on every device, including this one?')) return;
    try {
      await api.logoutAll();
      navigate('/login', { replace: true });
    } catch (err) {
      addToast('Could not sign out everywhere', errorMessage(err), 'alert');
    }
  };

  const handleDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeleteError(null);
    setDeleting(true);
    try {
      await api.deleteAccount(confirmText, user?.hasPassword ? deletePassword : undefined);
      navigate('/login', { replace: true });
    } catch (err) {
      setDeleteError(errorMessage(err));
      setDeleting(false);
    }
  };

  if (loadError !== null) {
    return (
      <div className="min-h-dvh bg-paper">
        <Navbar />
        <ErrorScreen
          variant="inline"
          error={loadError}
          onRetry={() => {
            setLoadError(null);
            setReloadKey((k) => k + 1);
          }}
        />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-dvh bg-paper">
        <Navbar />
        <main className="max-w-6xl 2xl:max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
          <PageSkeleton layout="profile" label="Loading your profile" />
        </main>
      </div>
    );
  }

  const confirmWord = user.isDemo ? 'delete' : user.email;
  const nameChanged =
    name.trim().length > 0 &&
    username.length >= 3 &&
    (name.trim() !== user.name || username !== (user.username ?? ''));

  return (
    <div className="min-h-dvh bg-paper">
      <Navbar />

      <main className="max-w-6xl 2xl:max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
        <Link to="/dashboard" className="inline-flex items-center gap-1.5 text-sm text-ink-2 hover:text-accent rounded">
          <ArrowLeft className="w-4 h-4" />
          All hackathons
        </Link>

        <div className="mt-5 grid grid-cols-[minmax(0,1fr)] gap-6 lg:gap-8 lg:grid-cols-[20rem_minmax(0,1fr)] items-start">
          {/* Left: who you are, at a glance, and the section menu. Stays in view while the right side scrolls */}
          <aside className="min-w-0 space-y-4 lg:sticky lg:top-24">
            <ProfileCard user={user} profile={profile} onToast={addToast} />
            <nav aria-label="Profile sections" className="-mx-4 px-4 lg:mx-0 lg:px-0 overflow-x-auto">
              <ul className="flex lg:flex-col gap-1 min-w-max lg:min-w-0">
                {SECTIONS.map((s) => (
                  <li key={s.id}>
                    <button
                      type="button"
                      onClick={() => showSection(s.id)}
                      aria-current={section === s.id ? 'page' : undefined}
                      className={`tap w-full inline-flex items-center gap-2.5 px-3 h-10 rounded-lg text-sm whitespace-nowrap transition-colors cursor-pointer ${
                        section === s.id
                          ? s.id === 'danger'
                            ? 'bg-danger-soft text-danger font-medium'
                            : 'bg-sunken text-ink font-medium'
                          : s.id === 'danger'
                            ? 'text-danger hover:bg-danger-soft'
                            : 'text-ink-2 hover:text-ink hover:bg-sunken'
                      }`}
                    >
                      <s.icon className="w-4 h-4 shrink-0" />
                      {s.label}
                    </button>
                  </li>
                ))}
              </ul>
            </nav>
          </aside>

          {/* Right: the chosen section */}
          <div className="min-w-0 space-y-6">
            {/* Kept mounted for every section, so the profile loads once and feeds the card on the left */}
            <ProfileShowcase section={SHOWCASE_PART[section]} onToast={addToast} onProfile={setProfile} />

            {section === 'overview' && (
              <>
                {/* Details */}
                <section aria-labelledby="details-heading" className="bg-surface border border-rule rounded-2xl px-5 py-5">
                  <h2 id="details-heading" className="font-display text-lg font-semibold">
                    Details
                  </h2>
                  <form onSubmit={handleSaveName} className="mt-4 space-y-3">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label htmlFor="profile-name" className="field-label">
                          Name
                        </label>
                        <input
                          id="profile-name"
                          type="text"
                          required
                          maxLength={100}
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          className="field"
                        />
                      </div>
                      <div>
                        <label htmlFor="profile-username" className="field-label">
                          Username
                        </label>
                        <div className="flex items-center rounded-lg border border-rule-strong bg-surface focus-within:border-accent focus-within:ring-3 focus-within:ring-accent-soft">
                          <span className="pl-3 text-sm text-ink-3">@</span>
                          <input
                            id="profile-username"
                            type="text"
                            required
                            minLength={3}
                            maxLength={30}
                            autoComplete="username"
                            value={username}
                            onChange={(e) => setUsername(cleanUsernameInput(e.target.value))}
                            className="tap flex-1 min-w-0 bg-transparent py-2 pl-1 pr-3 text-sm text-ink focus:outline-none"
                          />
                        </div>
                      </div>
                    </div>
                    <p className="text-xs text-ink-3">
                      Your username is unique. You can sign in with it instead of your email, teammates see it on the team
                      list, and it is the address of your public profile.
                    </p>
                    <button type="submit" className="btn btn-primary" disabled={!nameChanged || savingName}>
                      {savingName ? 'Saving…' : 'Save changes'}
                    </button>
                  </form>
                  <dl className="mt-4 text-sm divide-y divide-rule border-t border-rule">
                    {!user.isDemo && (
                      <div className="flex justify-between gap-4 py-2.5">
                        <dt className="text-ink-3">Email</dt>
                        <dd className="text-ink text-right break-all">{user.email}</dd>
                      </div>
                    )}
                    <div className="flex justify-between gap-4 py-2.5">
                      <dt className="text-ink-3">Member since</dt>
                      <dd className="text-ink text-right">
                        {new Date(user.createdAt).toLocaleDateString('en-US', { dateStyle: 'long' })}
                      </dd>
                    </div>
                    {user.isDemo && (
                      <div className="flex justify-between gap-4 py-2.5">
                        <dt className="text-ink-3">Deleted automatically</dt>
                        <dd className="text-ink text-right">{formatDate(user.expiresAt)}</dd>
                      </div>
                    )}
                  </dl>
                </section>
              </>
            )}

            {section === 'notifications' && (
              <>
                <NotificationSettings userId={user.id} onToast={addToast} />
                <CalendarSubscription onToast={addToast} />
              </>
            )}

            {section === 'security' && (
              <>
                {user.isDemo && (
                  <section className="bg-surface border border-rule rounded-2xl px-5 py-5">
                    <h2 className="font-display text-lg font-semibold">Security</h2>
                    <p className="mt-2 text-sm text-ink-2">
                      Demo accounts have no password or Google or GitHub sign-in, and are deleted after 24 hours. Create your own
                      account to keep your hackathons.
                    </p>
                  </section>
                )}
                {/* Sign-in */}
                {!user.isDemo && (
                  <section aria-labelledby="signin-heading" className="bg-surface border border-rule rounded-2xl px-5 py-5">
                    <h2 id="signin-heading" className="font-display text-lg font-semibold">
                      Sign-in methods
                    </h2>
                    <ul className="mt-3 text-sm divide-y divide-rule">
                      <li className="flex items-center justify-between gap-4 py-2.5">
                        <span className="text-ink">Email address</span>
                        <span className={user.emailVerified ? 'text-ok font-medium inline-flex items-center gap-1' : 'text-warn'}>
                          {user.emailVerified ? (
                            <>
                              <Check className="w-4 h-4" /> Confirmed
                            </>
                          ) : (
                            'Not confirmed yet (check your inbox)'
                          )}
                        </span>
                      </li>
                      <li className="flex items-center justify-between gap-4 py-2.5">
                        <span className="text-ink">Email and password</span>
                        <span className={user.hasPassword ? 'text-ok font-medium' : 'text-ink-3'}>
                          {user.hasPassword ? 'On' : 'Not set up'}
                        </span>
                      </li>
                      {(['google', 'github'] as const).map((provider) => {
                        const name = PROVIDER_NAMES[provider];
                        const connected = provider === 'google' ? user.hasGoogle : user.hasGithub;
                        // Another way to sign in must remain, or disconnecting would lock the account out
                        const canDisconnect = user.hasPassword || (provider === 'google' ? user.hasGithub : user.hasGoogle);
                        return (
                          <li key={provider} className="flex items-center justify-between gap-4 py-2.5">
                            <span className="text-ink">{name}</span>
                            {connected ? (
                              <span className="flex items-center gap-3">
                                <span className="text-ok font-medium inline-flex items-center gap-1">
                                  <Check className="w-4 h-4" /> Connected
                                </span>
                                {canDisconnect && (
                                  <button
                                    onClick={() => handleDisconnect(provider)}
                                    disabled={disconnecting !== null}
                                    className="btn btn-ghost text-sm py-1"
                                  >
                                    {disconnecting === provider ? 'Disconnecting…' : 'Disconnect'}
                                  </button>
                                )}
                              </span>
                            ) : isNativeApp() ? (
                              // Linking needs the website's session in the browser, which the app does not share
                              <span className="text-xs text-ink-3 text-right max-w-[12rem]">
                                Connect {name} from the Hackcrew website, then use it in the app.
                              </span>
                            ) : (
                              // A full-page navigation: the server sends the browser to the provider and back to this page
                              <a href={`/api/auth/${provider}?link=1`} className="btn btn-secondary text-sm py-1.5">
                                {provider === 'google' ? <GoogleLogo /> : <GitHubLogo />}
                                Connect {name}
                              </a>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                    {linkNotice && (
                      <p
                        role={linkNotice.ok ? 'status' : 'alert'}
                        className={`mt-2 px-4 py-3 rounded-lg text-sm ${
                          linkNotice.ok ? 'bg-ok-soft text-ok' : 'bg-danger-soft text-danger'
                        }`}
                      >
                        {linkNotice.text}
                      </p>
                    )}
                    {(!user.hasGoogle || !user.hasGithub) && (
                      <p className="mt-2 text-xs text-ink-3">
                        Connect the Google or GitHub account you use to sign in with one click.
                        {user.hasPassword && ' Your password keeps working too.'}
                      </p>
                    )}
                  </section>
                )}

                {!user.isDemo && (
                  <section aria-labelledby="password-heading" className="bg-surface border border-rule rounded-2xl px-5 py-5">
                    <h2 id="password-heading" className="font-display text-lg font-semibold">
                      Password
                    </h2>
                    {user.hasPassword ? (
                      <form onSubmit={handleChangePassword} className="mt-3 space-y-3">
                        {passwordError && (
                          <p role="alert" className="px-4 py-3 rounded-lg bg-danger-soft text-danger text-sm">
                            {passwordError}
                          </p>
                        )}
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div>
                            <label htmlFor="current-password" className="field-label">
                              Current password
                            </label>
                            <input
                              id="current-password"
                              type="password"
                              required
                              autoComplete="current-password"
                              value={currentPassword}
                              onChange={(e) => setCurrentPassword(e.target.value)}
                              className="field"
                            />
                          </div>
                          <div>
                            <label htmlFor="new-password" className="field-label">
                              New password
                            </label>
                            <input
                              id="new-password"
                              type="password"
                              required
                              minLength={8}
                              autoComplete="new-password"
                              value={newPassword}
                              onChange={(e) => setNewPassword(e.target.value)}
                              className="field"
                            />
                          </div>
                        </div>
                        <p className="text-xs text-ink-3">At least 8 characters. Other devices will be signed out.</p>
                        <button type="submit" className="btn btn-secondary" disabled={savingPassword}>
                          <KeyRound className="w-4 h-4" />
                          {savingPassword ? 'Changing…' : 'Change password'}
                        </button>
                      </form>
                    ) : (
                      <>
                        <p className="mt-2 text-sm text-ink-2 max-w-prose">
                          You have no password yet. We can email a link to <span className="break-all">{user.email}</span> to set one,
                          so you can also sign in with your email or username.
                        </p>
                        {passwordError && (
                          <p role="alert" className="mt-3 px-4 py-3 rounded-lg bg-danger-soft text-danger text-sm">
                            {passwordError}
                          </p>
                        )}
                        {linkSent ? (
                          <p role="status" className="mt-3 px-4 py-3 rounded-lg bg-ok-soft text-ok text-sm">
                            Check your inbox and spam folder for the link. Setting the password signs out your other devices.
                          </p>
                        ) : (
                          <button onClick={handleSendPasswordLink} disabled={sendingLink} className="btn btn-secondary mt-4 max-w-full whitespace-normal">
                            <KeyRound className="w-4 h-4" />
                            {sendingLink ? 'Sending…' : 'Email me a link to set a password'}
                          </button>
                        )}
                      </>
                    )}
                  </section>
                )}

                {!user.isDemo && <GitHubRepoAccess />}

                {/* Devices (demo accounts cannot sign back in, so this would only lock them out) */}
                {!user.isDemo && (
                  <section aria-labelledby="devices-heading" className="bg-surface border border-rule rounded-2xl px-5 py-5">
                    <h2 id="devices-heading" className="font-display text-lg font-semibold">
                      Devices
                    </h2>
                    <p className="mt-2 text-sm text-ink-2">
                      Signed in on a shared or lost device? Sign out everywhere, then sign in again here.
                    </p>
                    <button onClick={handleSignOutEverywhere} className="btn btn-secondary mt-4">
                      <LogOut className="w-4 h-4" />
                      Sign out of all devices
                    </button>
                  </section>
                )}
              </>
            )}

            {section === 'data' && (
              <>
                <AndroidDownload card="Android app" />

                <section aria-labelledby="export-heading" className="bg-surface border border-rule rounded-2xl px-5 py-5">
                  <h2 id="export-heading" className="font-display text-lg font-semibold">
                    Your data
                  </h2>
                  <p className="mt-2 text-sm text-ink-2 max-w-prose">
                    Download your account details, hackathons, projects and activity as one JSON file, to keep a copy or
                    move it somewhere else.
                  </p>
                  <a href="/api/profile/me/export" download className="btn btn-secondary mt-4">
                    <Download className="w-4 h-4" />
                    Download your data
                  </a>
                </section>
              </>
            )}

            {section === 'danger' && (
              <>
                {/* Delete */}
                <section aria-labelledby="delete-heading" className="bg-surface border border-danger/40 rounded-2xl px-5 py-5">
                  <h2 id="delete-heading" className="font-display text-lg font-semibold text-danger">
                    Delete account
                  </h2>
                  <p className="mt-2 text-sm text-ink-2">
                    Permanently deletes your account and all of your hackathons, tasks and team lists. This cannot be undone.
                  </p>
                  <form onSubmit={handleDelete} className="mt-4 space-y-3">
                    {deleteError && (
                      <p role="alert" className="px-4 py-3 rounded-lg bg-danger-soft text-danger text-sm">
                        {deleteError}
                      </p>
                    )}
                    <div>
                      <label htmlFor="delete-confirm" className="field-label">
                        Type <span className="font-semibold text-ink">{confirmWord}</span> to confirm
                      </label>
                      <input
                        id="delete-confirm"
                        type="text"
                        autoComplete="off"
                        value={confirmText}
                        onChange={(e) => setConfirmText(e.target.value)}
                        className="field"
                      />
                    </div>
                    {user.hasPassword && (
                      <div>
                        <label htmlFor="delete-password" className="field-label">
                          Password
                        </label>
                        <input
                          id="delete-password"
                          type="password"
                          autoComplete="current-password"
                          value={deletePassword}
                          onChange={(e) => setDeletePassword(e.target.value)}
                          className="field"
                        />
                      </div>
                    )}
                    <button
                      type="submit"
                      className="btn btn-danger"
                      disabled={
                        deleting ||
                        confirmText.trim().toLowerCase() !== confirmWord.toLowerCase() ||
                        (user.hasPassword && !deletePassword)
                      }
                    >
                      <Trash2 className="w-4 h-4" />
                      {deleting ? 'Deleting…' : 'Delete my account'}
                    </button>
                  </form>
                </section>
              </>
            )}
          </div>
        </div>
      </main>

      <ToastContainer toasts={toasts} onRemoveToast={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))} />
    </div>
  );
}
