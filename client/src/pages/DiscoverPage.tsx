import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Bell, BellRing, CalendarPlus, ExternalLink, Search } from 'lucide-react';
import { Navbar } from '@/components/Navbar';
import { InlineError } from '@/components/ErrorScreen';
import { PageSkeleton } from '@/components/Loading';
import { ToastContainer } from '@/components/ToastContainer';
import { api, ApiError } from '@/lib/api';
import { DiscoverEvent, ToastMessage } from '@/lib/types';
import { describeDeadline, formatDate, generateId } from '@/lib/utils';

const MODE_LABEL: Record<string, string> = { online: 'Online', offline: 'In person', hybrid: 'Hybrid' };
const DEBOUNCE_MS = 400;
const errorMessage = (err: unknown) => (err instanceof Error ? err.message : 'Please try again.');

/** Upcoming hackathons that teams listed, to add to your own in one click */
export default function DiscoverPage() {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [events, setEvents] = useState<DiscoverEvent[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const cache = useRef(new Map<string, DiscoverEvent[]>());
  const query = q.trim().toLowerCase();

  const addToast = (title: string, message: string, type: ToastMessage['type'] = 'success') =>
    setToasts((prev) => [...prev, { id: generateId(), title, message, type }]);

  useEffect(() => {
    const cached = cache.current.get(query);
    if (cached) {
      setEvents(cached);
      return;
    }
    let live = true;
    const timer = setTimeout(
      () => {
        api
          .discoverEvents(query)
          .then((found) => {
            cache.current.set(query, found);
            if (live) {
              setEvents(found);
              setError(null);
            }
          })
          .catch((err) => live && setError(err));
      },
      query ? DEBOUNCE_MS : 0
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [query, attempt]);

  const add = async (event: DiscoverEvent) => {
    setBusy(event.id);
    try {
      const hackathon = await api.addDiscoverEvent(event.id);
      cache.current.clear();
      window.dispatchEvent(new Event('hackathons-changed'));
      navigate(`/dashboard/hackathons/${hackathon.id}`);
    } catch (err) {
      const existing = err instanceof ApiError && typeof err.data.hackathonId === 'string' ? err.data.hackathonId : null;
      if (existing) navigate(`/dashboard/hackathons/${existing}`);
      else addToast('Could not add it', errorMessage(err), 'alert');
    } finally {
      setBusy(null);
    }
  };

  const follow = async (event: DiscoverEvent) => {
    const on = !event.following;
    setBusy(event.id);
    try {
      await api.followEvent(event.id, on);
      cache.current.clear();
      setEvents((list) => (list ?? []).map((x) => (x.id === event.id ? { ...x, following: on } : x)));
      addToast(
        on ? 'Reminder on' : 'Reminder off',
        on
          ? `You'll be reminded 3 days and 1 day before ${event.registrationDeadline ? 'registration closes' : 'it starts'}, in the bell menu and on devices with notifications on.`
          : `No more reminders about ${event.title}.`
      );
    } catch (err) {
      addToast('Could not change the reminder', errorMessage(err), 'alert');
    } finally {
      setBusy(null);
    }
  };

  // The listing whose report choices are open
  const [reporting, setReporting] = useState<string | null>(null);
  const report = async (event: DiscoverEvent, reason: 'spam' | 'wrong' | 'other') => {
    setReporting(null);
    try {
      await api.reportEvent(event.id, reason);
      cache.current.clear();
      setEvents((list) => (list ?? []).map((x) => (x.id === event.id ? { ...x, reported: true } : x)));
      addToast('Thanks for reporting it', 'Listings several people report are hidden until someone checks them.');
    } catch (err) {
      addToast('Could not send the report', errorMessage(err), 'alert');
    }
  };

  return (
    <div className="min-h-dvh bg-paper">
      <Navbar />
      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-8 sm:py-10">
        <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight">Discover hackathons</h1>
        <p className="mt-2 text-ink-2 max-w-prose">
          Upcoming hackathons other teams are taking part in. Add one and it lands in your hackathons with its dates and
          website filled in. To share one of yours, open it and choose List on Discover.
        </p>

        <label className="relative mt-6 block">
          <span className="sr-only">Search by name or track</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-3" aria-hidden="true" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            maxLength={60}
            placeholder="AI, climate, Web3…"
            className="field pl-9"
          />
        </label>

        <div className="mt-6">
          {error ? (
            <InlineError
              error={error}
              what="upcoming hackathons"
              onRetry={() => {
                setError(null);
                setAttempt((n) => n + 1);
              }}
            />
          ) : !events ? (
            <PageSkeleton layout="list" label="Loading upcoming hackathons" />
          ) : events.length === 0 ? (
            <div className="bg-surface border border-rule rounded-2xl px-5 py-8 text-center">
              <p className="font-medium">{query ? `No upcoming hackathons match “${q.trim()}”.` : 'No hackathons listed yet.'}</p>
              <p className="mt-1 text-sm text-ink-2">
                Be the first: open one of your hackathons with a deadline still to come and choose List on Discover.
              </p>
              <Link to="/dashboard" className="btn btn-secondary mt-4">
                Go to your hackathons
              </Link>
            </div>
          ) : (
            <ul className="space-y-3">
              {events.map((e) => (
                <li key={e.id} className="bg-surface border border-rule rounded-2xl px-5 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="font-display text-lg font-semibold">{e.title}</h2>
                      <p className="text-sm text-ink-2">
                        {[e.domain, e.mode ? MODE_LABEL[e.mode] : ''].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <a href={e.websiteLink} target="_blank" rel="noopener noreferrer nofollow" className="btn btn-secondary text-sm py-1.5">
                        <ExternalLink className="w-4 h-4" />
                        Website
                      </a>
                      {!e.addedHackathonId &&
                        !e.mine &&
                        (e.following || !e.registrationDeadline || new Date(e.registrationDeadline) > new Date()) && (
                          <button
                            onClick={() => follow(e)}
                            disabled={busy === e.id}
                            aria-pressed={e.following}
                            className="btn btn-secondary text-sm py-1.5"
                          >
                            {e.following ? <BellRing className="w-4 h-4" /> : <Bell className="w-4 h-4" />}
                            {e.following ? 'Reminder on' : 'Remind me'}
                          </button>
                        )}
                      {e.addedHackathonId ? (
                        <Link to={`/dashboard/hackathons/${e.addedHackathonId}`} className="btn btn-secondary text-sm py-1.5">
                          In your hackathons
                        </Link>
                      ) : e.mine ? (
                        <span className="self-center text-sm text-ink-3">Listed by you</span>
                      ) : (
                        <button onClick={() => add(e)} disabled={busy === e.id} className="btn btn-primary text-sm py-1.5">
                          <CalendarPlus className="w-4 h-4" />
                          {busy === e.id ? 'Adding…' : 'Add to my hackathons'}
                        </button>
                      )}
                    </div>
                  </div>
                  <dl className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2 text-sm">
                    <div>
                      <dt className="text-ink-3 text-xs">Starts</dt>
                      <dd>{formatDate(e.kickoffDate)}</dd>
                    </div>
                    {e.registrationDeadline && (
                      <div>
                        <dt className="text-ink-3 text-xs">Register by</dt>
                        <dd>{formatDate(e.registrationDeadline)}</dd>
                      </div>
                    )}
                    <div>
                      <dt className="text-ink-3 text-xs">Submissions close</dt>
                      <dd>
                        {formatDate(e.submissionDeadline)} <span className="text-ink-3">({describeDeadline(e.submissionDeadline)})</span>
                      </dd>
                    </div>
                  </dl>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  {e.added > 0 ? (
                    <p className="text-xs text-ink-3">
                      {e.added} {e.added === 1 ? 'person has' : 'people have'} added it
                    </p>
                  ) : (
                    <span />
                  )}
                  {!e.mine &&
                    (e.reported ? (
                      <span className="text-xs text-ink-3">Reported, thanks</span>
                    ) : (
                      reporting === e.id ? (
                        <span className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="text-ink-3">Report as:</span>
                          {(
                            [
                              ['spam', 'Spam'],
                              ['wrong', 'Wrong details'],
                              ['other', 'Something else'],
                            ] as const
                          ).map(([reason, label]) => (
                            <button key={reason} type="button" onClick={() => report(e, reason)} className="btn btn-secondary text-xs py-1">
                              {label}
                            </button>
                          ))}
                          <button type="button" onClick={() => setReporting(null)} className="btn btn-ghost text-xs py-1">
                            Cancel
                          </button>
                        </span>
                      ) : (
                        <button type="button" onClick={() => setReporting(e.id)} className="tap-area text-xs text-ink-3 hover:text-danger hover:underline">
                          Report
                        </button>
                      )
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </main>
      <ToastContainer toasts={toasts} onRemoveToast={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))} />
    </div>
  );
}
