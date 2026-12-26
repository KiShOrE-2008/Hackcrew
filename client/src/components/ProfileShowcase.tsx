import React, { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Copy, ExternalLink, Share2 } from 'lucide-react';
import { api } from '@/lib/api';
import { ProfileSettings } from '@/lib/types';
import { ActivityHeatmap } from './ActivityHeatmap';
import { ProfileBadges } from './ProfileBadges';
import { ProfileHackathonList } from './ProfileHackathonList';
import { ProfileProjectList } from './ProfileProjectList';
import { Spinner } from './Loading';
import { ProfileLinksEditor } from './ProfileLinksEditor';

export type ShowcaseSection = 'activity' | 'links' | 'public';

interface Props {
  onToast: (title: string, message: string, type?: 'success' | 'alert' | 'info') => void;
  // Which part to show; null shows nothing but keeps the profile loaded for the rest of the page
  section: ShowcaseSection | null;
  // Called with the profile whenever it is loaded or saved
  onProfile?: (profile: ProfileSettings) => void;
}

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : 'Please try again.');

/** The profile page's activity heatmap, profile links and public profile settings, one part at a time */
export const ProfileShowcase: React.FC<Props> = ({ onToast, section, onProfile }) => {
  const [profile, setProfile] = useState<ProfileSettings | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [bio, setBio] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    const load = () =>
      api
        .myProfile()
        .then((p) => {
          setProfile(p);
          setBio(p.bio);
        })
        .catch((err) => setLoadError(errorMessage(err)));
    load();
    // The public link is the username, so reload after it is changed in Details
    window.addEventListener('profile-updated', load);
    return () => window.removeEventListener('profile-updated', load);
  }, []);

  // The page's identity card shows the same profile
  useEffect(() => {
    if (profile) onProfile?.(profile);
  }, [profile, onProfile]);

  const publicUrl = profile?.handle ? `${window.location.origin}/u/${profile.handle}` : '';

  const save = async (changes: Parameters<typeof api.updateMyProfile>[0], toast?: [string, string]) => {
    setSaving(true);
    setFormError(null);
    try {
      const updated = await api.updateMyProfile(changes);
      setProfile(updated);
      setBio(updated.bio);
      if (toast) onToast(...toast);
      return true;
    } catch (err) {
      setFormError(errorMessage(err));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    save(
      { bio: bio.trim(), isPublic: true },
      profile?.isPublic
        ? ['Profile saved', 'Your public profile is updated.']
        : ['Profile is public', 'Anyone with the link can now see it.']
    );
  };

  const toggleHidden = (id: string, hidden: boolean) => {
    if (!profile) return;
    const ids = new Set(profile.hackathons.filter((h) => h.hidden).map((h) => h.id));
    if (hidden) ids.add(id);
    else ids.delete(id);
    // Show the change straight away; save() replaces it with the server's copy
    setProfile({
      ...profile,
      hackathons: profile.hackathons.map((h) => (h.id === id ? { ...h, hidden } : h)),
    });
    save({ hiddenHackathonIds: [...ids] });
  };

  const toggleShownProject = (id: string, shown: boolean) => {
    if (!profile) return;
    const ids = new Set(profile.projects.filter((p) => p.shown).map((p) => p.id));
    if (shown) ids.add(id);
    else ids.delete(id);
    setProfile({
      ...profile,
      projects: profile.projects.map((p) => (p.id === id ? { ...p, shown } : p)),
    });
    save({ shownProjectIds: [...ids] });
  };

  const share = async () => {
    if (!publicUrl) return;
    if (navigator.share) {
      try {
        await navigator.share({
          title: `${profile?.name} on Hackcrew`,
          url: publicUrl,
        });
        return;
      } catch {
        // Cancelled or unsupported: fall back to copying the link
      }
    }
    try {
      await navigator.clipboard.writeText(publicUrl);
      onToast('Link copied', publicUrl);
    } catch {
      onToast('Copy this link', publicUrl, 'info');
    }
  };

  if (section === null) return null;
  if (loadError) {
    return (
      <p role="alert" className="px-4 py-3 rounded-lg bg-danger-soft text-danger text-sm">
        Could not load your hackathon activity. {loadError}
      </p>
    );
  }
  if (!profile) {
    return <Spinner label="Loading your hackathon activity…" />;
  }

  const shownCount = profile.hackathons.filter((h) => !h.hidden).length;
  const bioChanged = bio.trim() !== profile.bio;

  if (section === 'activity') {
    return (
      <section aria-labelledby="activity-heading" className="bg-surface border border-rule rounded-2xl px-5 py-5">
        <h2 id="activity-heading" className="font-display text-lg font-semibold">
          Hackathon activity
        </h2>
        <div className="mt-2">
          <ActivityHeatmap
            hackathons={profile.hackathons}
            projects={profile.projects}
            activity={profile.activity}
            subject="You"
            linkFor={(ref) => (ref.kind === 'hackathon' ? `/dashboard/hackathons/${ref.id}` : `/projects/${ref.id}`)}
          />
          <ProfileBadges hackathons={profile.hackathons} activity={profile.activity} showNext />
        </div>
      </section>
    );
  }

  if (section === 'links') {
    return (
      <ProfileLinksEditor
        key={JSON.stringify(profile.links)}
        links={profile.links}
        onToast={onToast}
        onSave={async (links) => {
          const updated = await api.updateMyProfile({ links });
          setProfile(updated);
          return updated.links;
        }}
      />
    );
  }

  return (
    <section aria-labelledby="public-heading" className="bg-surface border border-rule rounded-2xl px-5 py-5">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 id="public-heading" className="font-display text-lg font-semibold">
          Public profile
        </h2>
        <span className={`text-sm font-medium ${profile.isPublic ? 'text-ok' : 'text-ink-3'}`}>
          {profile.isPublic ? 'Public' : 'Private'}
        </span>
      </div>

      {!profile.canBePublic ? (
        <p className="mt-2 text-sm text-ink-2">
          Demo accounts can't have a public profile. Create your own account to share your hackathons.
        </p>
      ) : (
        <>
          <p className="mt-2 text-sm text-ink-2 max-w-prose">
            A page you can share with anyone, even people without an account. It shows your name, bio, the activity
            above, and the hackathons you choose below with your team role, result and prize. Your email, tasks, problem
            statements and teammates' details are never shown.
          </p>

          {profile.isPublic && (
            <div className="mt-4 flex flex-wrap items-center gap-2 bg-sunken rounded-xl px-4 py-3">
              <a
                href={publicUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-sm text-accent font-medium break-all hover:underline"
              >
                {publicUrl.replace(/^https?:\/\//, '')}
              </a>
              <span className="flex-1" />
              <button onClick={share} className="btn btn-primary text-sm py-1.5">
                {typeof navigator.share === 'function' ? <Share2 className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                Share
              </button>
              <Link to={`/u/${profile.handle}`} className="btn btn-secondary text-sm py-1.5">
                <ExternalLink className="w-4 h-4" />
                View
              </Link>
            </div>
          )}

          {profile.isPublic && <HeatmapPicture handle={profile.handle} publicUrl={publicUrl} onToast={onToast} />}

          <form onSubmit={handleSubmit} className="mt-4 space-y-3">
            {formError && (
              <p role="alert" className="px-4 py-3 rounded-lg bg-danger-soft text-danger text-sm">
                {formError}
              </p>
            )}
            <p className="text-sm text-ink-2">
              Your profile address is{' '}
              <span className="font-medium text-ink">
                {window.location.host}/u/{profile.handle}
              </span>
              . It follows your username, which you can change under Details.
            </p>
            <div>
              <label htmlFor="profile-bio" className="field-label">
                Short bio (optional)
              </label>
              <textarea
                id="profile-bio"
                rows={2}
                maxLength={160}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Full-stack developer who loves AI hackathons"
                className="field resize-y"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              {profile.isPublic ? (
                <>
                  <button type="submit" className="btn btn-primary" disabled={saving || !bioChanged}>
                    {saving ? 'Saving…' : 'Save'}
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      save({ isPublic: false }, ['Profile is private', 'The public link no longer works.'])
                    }
                    className="btn btn-secondary"
                  >
                    Make private
                  </button>
                </>
              ) : (
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? 'Saving…' : 'Make my profile public'}
                </button>
              )}
            </div>
          </form>

          <LookingForTeam
            key={`${profile.lookingForTeam}-${profile.skills.join(',')}`}
            isPublic={profile.isPublic}
            lookingForTeam={profile.lookingForTeam}
            skills={profile.skills}
            saving={saving}
            onSave={(changes) =>
              save(changes, [
                changes.lookingForTeam ? 'You are listed' : 'Saved',
                changes.lookingForTeam
                  ? 'People searching for teammates on the Friends page can find you.'
                  : 'You no longer show up in the teammate search.',
              ])
            }
          />
        </>
      )}

      <div className="mt-6 pt-4 border-t border-rule">
        <h3 className="text-sm font-semibold">
          Your hackathons{' '}
          {profile.canBePublic && (
            <span className="font-normal text-ink-3">
              ({shownCount} of {profile.hackathons.length} shown publicly)
            </span>
          )}
        </h3>
        {profile.hackathons.length === 0 ? (
          <p className="mt-2 text-sm text-ink-2">Hackathons you add or join will appear here.</p>
        ) : (
          <ProfileHackathonList
            hackathons={profile.hackathons}
            onToggleHidden={profile.canBePublic ? toggleHidden : undefined}
          />
        )}
      </div>

      <div className="mt-6 pt-4 border-t border-rule">
        <h3 className="text-sm font-semibold">
          Your projects{' '}
          {profile.canBePublic && profile.projects.length > 0 && (
            <span className="font-normal text-ink-3">
              ({profile.projects.filter((p) => p.shown && p.status !== 'archived').length} of {profile.projects.length}{' '}
              shown publicly)
            </span>
          )}
        </h3>
        {profile.projects.length === 0 ? (
          <p className="mt-2 text-sm text-ink-2">Projects you start or collaborate on will appear here.</p>
        ) : (
          <>
            {profile.canBePublic && (
              <p className="mt-1 text-xs text-ink-3">
                Projects stay off your public profile until you tick them. Only the name, pitch, status, tech stack and
                the code and demo links are shown; archived projects are never shown.
              </p>
            )}
            <ProfileProjectList
              projects={profile.projects}
              onToggleShown={profile.canBePublic ? toggleShownProject : undefined}
            />
          </>
        )}
      </div>
    </section>
  );
};

/** The heatmap as a picture for a README or portfolio, with the Markdown to paste */
const HeatmapPicture: React.FC<{ handle: string; publicUrl: string; onToast: Props['onToast'] }> = ({ handle, publicUrl, onToast }) => {
  const src = `${window.location.origin}/api/profile/${encodeURIComponent(handle)}/heatmap.svg`;
  const markdown = `[![My hackathon activity on Hackcrew](${src})](${publicUrl})`;
  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onToast(`${what} copied`, 'Paste it into your README or portfolio.');
    } catch {
      onToast(`Copy the ${what.toLowerCase()}`, text, 'info');
    }
  };
  return (
    <div className="mt-3 rounded-xl border border-rule px-4 py-3">
      <h3 className="text-sm font-semibold">Heatmap picture</h3>
      <p className="mt-1 text-xs text-ink-3">
        Your activity as an image for a GitHub README, portfolio or résumé. It counts only what your public profile shows,
        and refreshes every hour.
      </p>
      <div className="mt-3 overflow-x-auto">
        <img src={src} alt="Your hackathon activity heatmap" width={714} height={164} className="max-w-none" />
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={() => copy(markdown, 'Markdown')} className="btn btn-secondary text-sm py-1.5">
          <Copy className="w-4 h-4" />
          Copy for a README
        </button>
        <button type="button" onClick={() => copy(src, 'Image link')} className="btn btn-secondary text-sm py-1.5">
          <Copy className="w-4 h-4" />
          Copy image link
        </button>
      </div>
    </div>
  );
};

/** Whether teammate search lists you, and the skills it matches on */
const LookingForTeam: React.FC<{
  isPublic: boolean;
  lookingForTeam: boolean;
  skills: string[];
  saving: boolean;
  onSave: (changes: { lookingForTeam: boolean; skills: string[] }) => Promise<boolean>;
}> = ({ isPublic, lookingForTeam, skills, saving, onSave }) => {
  const [on, setOn] = useState(lookingForTeam);
  const [text, setText] = useState(skills.join(', '));
  const list = text
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const changed = on !== lookingForTeam || list.join(',') !== skills.join(',');
  return (
    <form
      className="mt-6 pt-4 border-t border-rule space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        void onSave({ lookingForTeam: on, skills: list.slice(0, 12) });
      }}
    >
      <div>
        <h3 className="text-sm font-semibold">Looking for a team</h3>
        <p className="mt-1 text-xs text-ink-3">
          {isPublic
            ? 'Shows a "Looking for a team" note on your public profile and lists you in the teammate search on the Friends page.'
            : 'Make your profile public first: only public profiles show up in the teammate search.'}
        </p>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} className="tap w-4 h-4" />
        I'm looking for a team
      </label>
      <div>
        <label htmlFor="profile-skills" className="field-label">
          Skills (comma separated, up to 12)
        </label>
        <input
          id="profile-skills"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={400}
          placeholder="React, Python, UI design, pitching"
          className="field"
        />
      </div>
      <button type="submit" className="btn btn-primary" disabled={saving || !changed}>
        {saving ? 'Saving…' : 'Save'}
      </button>
    </form>
  );
};
