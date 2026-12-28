import { useEffect, useState } from 'react';
import { Navbar } from '@/components/Navbar';
import { InlineError } from '@/components/ErrorScreen';
import { PageSkeleton } from '@/components/Loading';
import { ToastContainer } from '@/components/ToastContainer';
import { api, type AdminAppUpdate, type AdminOverview, type AdminReport } from '@/lib/api';
import { ToastMessage } from '@/lib/types';
import { formatDate, generateId } from '@/lib/utils';

const REASON: Record<string, string> = { spam: 'Spam', wrong: 'Wrong details', other: 'Something else' };

const phones = (n: number) => `${n} ${n === 1 ? 'phone' : 'phones'}`;

/** For whoever runs the site: sign-ups and totals, and the reported Discover listings */
export default function AdminPage() {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [reports, setReports] = useState<AdminReport[] | null>(null);
  const [appUpdate, setAppUpdate] = useState<AdminAppUpdate | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const addToast = (title: string, message: string, type: ToastMessage['type'] = 'success') =>
    setToasts((prev) => [...prev, { id: generateId(), title, message, type }]);

  useEffect(() => {
    Promise.all([api.adminOverview(), api.adminReports(), api.adminAppUpdate()])
      .then(([o, r, u]) => {
        setAppUpdate(u);
        setOverview(o);
        setReports(r);
        setError(null);
      })
      .catch(setError);
  }, [attempt]);

  const act = async (report: AdminReport, action: 'clear' | 'remove') => {
    if (action === 'remove' && !confirm(`Remove "${report.title}" from Discover? Hackathons people already added stay theirs.`)) return;
    try {
      if (action === 'clear') await api.adminClearReports(report.id);
      else await api.adminRemoveEvent(report.id);
      setReports((list) => (list ?? []).filter((r) => r.id !== report.id));
      addToast(action === 'clear' ? 'Reports cleared' : 'Listing removed', action === 'clear' ? 'It shows on Discover again.' : 'It is gone from Discover.');
    } catch (err) {
      addToast('Could not do that', err instanceof Error ? err.message : 'Please try again.', 'alert');
    }
  };

  const notifyOldApps = async () => {
    if (!appUpdate || !confirm(`Send a notification to ${phones(appUpdate.waiting)} about version ${appUpdate.version}?`)) return;
    setSending(true);
    try {
      const { sent, ...now } = await api.adminNotifyOldApps();
      setAppUpdate(now);
      if (sent) addToast('Notification sent', `It reached ${phones(sent)}.`);
      else addToast('Nothing was sent', 'No phone could be reached. Those that uninstalled the app were taken off the list.', 'alert');
    } catch (err) {
      addToast('Could not send it', err instanceof Error ? err.message : 'Please try again.', 'alert');
    } finally {
      setSending(false);
    }
  };

  const max = Math.max(1, ...(overview?.signups ?? []).map((d) => d.count));
  const last7 = (overview?.signups ?? []).slice(-7).reduce((n, d) => n + d.count, 0);
  const last30 = (overview?.signups ?? []).reduce((n, d) => n + d.count, 0);

  return (
    <div className="min-h-dvh bg-paper">
      <Navbar />
      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6">
        <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight">Admin</h1>
        {error ? (
          <InlineError error={error} what="the admin page" onRetry={() => setAttempt((n) => n + 1)} />
        ) : !overview || !reports || !appUpdate ? (
          <PageSkeleton layout="list" label="Loading the admin page" />
        ) : (
          <>
            <section aria-label="Totals" className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              {(
                [
                  ['Accounts', overview.accounts],
                  ['New this week', last7],
                  ['Hackathons', overview.hackathons],
                  ['Projects', overview.projects],
                  ['Discover listings', overview.listings],
                ] as const
              ).map(([label, value]) => (
                <div key={label} className="bg-surface border border-rule rounded-2xl px-4 py-3">
                  <p className="text-xs text-ink-3">{label}</p>
                  <p className="font-display text-2xl font-semibold tabular-nums">{value}</p>
                </div>
              ))}
            </section>

            <section aria-labelledby="signups-heading" className="bg-surface border border-rule rounded-2xl px-5 py-5">
              <h2 id="signups-heading" className="font-display text-lg font-semibold">
                Sign-ups, last 30 days
              </h2>
              <p className="mt-1 text-sm text-ink-2">
                {last30} new {last30 === 1 ? 'account' : 'accounts'}, not counting {overview.demoAccounts} demo{' '}
                {overview.demoAccounts === 1 ? 'account' : 'accounts'} right now.
              </p>
              <div className="mt-4 flex items-end gap-[3px] h-28" role="img" aria-label={`Sign-ups per day: ${overview.signups.map((d) => `${d.day} ${d.count}`).join(', ')}`}>
                {overview.signups.map((d) => (
                  <span
                    key={d.day}
                    title={`${formatDate(d.day)}: ${d.count}`}
                    className={`flex-1 rounded-t-[3px] ${d.count ? 'bg-accent' : 'bg-sunken'}`}
                    style={{ height: `${Math.max(4, (d.count / max) * 100)}%` }}
                  />
                ))}
              </div>
            </section>

            <section aria-labelledby="app-heading" className="bg-surface border border-rule rounded-2xl px-5 py-5">
              <h2 id="app-heading" className="font-display text-lg font-semibold">
                Android app {appUpdate.version}
              </h2>
              <p className="mt-1 text-sm text-ink-2">
                {!appUpdate.ready
                  ? 'Phone notifications are not set up on this server, so older apps only see the notice when they are opened.'
                  : `${phones(appUpdate.waiting)} with an older app still to notify, ${appUpdate.notified} notified.`}{' '}
                {appUpdate.ready && 'Phones with notifications off see a notice when the app is opened.'}
              </p>
              {appUpdate.ready && appUpdate.waiting > 0 && (
                <button type="button" onClick={notifyOldApps} disabled={sending} className="btn btn-primary text-sm mt-4">
                  {sending ? 'Sending…' : 'Notify older apps'}
                </button>
              )}
            </section>

            <section aria-labelledby="reports-heading" className="bg-surface border border-rule rounded-2xl">
              <h2 id="reports-heading" className="font-display text-lg font-semibold px-5 pt-5 pb-3">
                Reported listings
              </h2>
              {reports.length === 0 ? (
                <p className="px-5 pb-5 text-sm text-ink-3">Nothing reported.</p>
              ) : (
                <ul className="divide-y divide-rule">
                  {reports.map((r) => (
                    <li key={r.id} className="px-5 py-4 flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-medium">{r.title}</p>
                        <p className="text-sm text-ink-2 break-all">
                          <a href={r.websiteLink} target="_blank" rel="noopener noreferrer nofollow" className="hover:underline">
                            {r.websiteLink}
                          </a>
                        </p>
                        <p className="mt-1 text-xs text-ink-3">
                          {r.reports} {r.reports === 1 ? 'report' : 'reports'} ({r.reasons.map((x) => REASON[x] ?? x).join(', ')}) · listed by{' '}
                          {r.listedBy} {r.listedByEmail && `<${r.listedByEmail}>`}
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <button type="button" onClick={() => act(r, 'clear')} className="btn btn-secondary text-sm py-1.5">
                          It's fine
                        </button>
                        <button type="button" onClick={() => act(r, 'remove')} className="btn btn-danger text-sm py-1.5">
                          Remove
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </main>
      <ToastContainer toasts={toasts} onRemoveToast={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))} />
    </div>
  );
}
