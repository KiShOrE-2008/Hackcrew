import React, { useEffect, useState } from 'react';
import { CalendarSync, Copy } from 'lucide-react';
import { api } from '@/lib/api';

interface Props {
  onToast: (title: string, message: string, type?: 'success' | 'alert' | 'info') => void;
}

/**
 * A private calendar link that calendar apps keep checking, so changed deadlines update by themselves. The link is
 * shown once when it is made; making a new one turns the old one off
 */
export const CalendarSubscription: React.FC<Props> = ({ onToast }) => {
  const [active, setActive] = useState<boolean | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api
      .calendarFeed()
      .then((f) => setActive(f.active))
      .catch(() => setActive(false));
  }, []);

  const make = async () => {
    if (active && !confirm('Make a new link? The old link stops working, so calendars using it stop updating.')) return;
    setBusy(true);
    try {
      setUrl(await api.createCalendarFeed());
      setActive(true);
    } catch (err) {
      onToast('Could not make the link', err instanceof Error ? err.message : 'Please try again.', 'alert');
    } finally {
      setBusy(false);
    }
  };

  const turnOff = async () => {
    if (!confirm('Turn the calendar link off? Calendars using it stop updating.')) return;
    setBusy(true);
    try {
      await api.deleteCalendarFeed();
      setActive(false);
      setUrl(null);
      onToast('Calendar link turned off', 'Calendars using it no longer update.');
    } catch (err) {
      onToast('Could not turn it off', err instanceof Error ? err.message : 'Please try again.', 'alert');
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      onToast('Link copied', 'Paste it into your calendar app as a calendar from a URL.');
    } catch {
      onToast('Copy this link', url, 'info');
    }
  };

  const webcal = url?.replace(/^https?:/, 'webcal:');
  const google = url && `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal!)}`;

  return (
    <section aria-labelledby="calendar-heading" className="bg-surface border border-rule rounded-2xl px-5 py-5">
      <h2 id="calendar-heading" className="font-display text-lg font-semibold">
        Calendar
      </h2>
      <p className="mt-2 text-sm text-ink-2 max-w-prose">
        Subscribe to your hackathon deadlines in Google Calendar, Apple Calendar or Outlook. Unlike the downloaded file,
        the subscription keeps itself up to date: new hackathons and changed dates show up there by themselves (calendar
        apps check every few hours).
      </p>

      {url ? (
        <div className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2 bg-sunken rounded-xl px-4 py-3">
            <code className="text-xs break-all flex-1 min-w-0">{url}</code>
            <button type="button" onClick={copy} className="btn btn-secondary text-sm py-1.5">
              <Copy className="w-4 h-4" />
              Copy
            </button>
          </div>
          <p className="text-xs text-ink-3">
            Keep this link private: anyone with it can see your hackathon dates. It is shown only now.
          </p>
          <div className="flex flex-wrap gap-2">
            <a href={google!} target="_blank" rel="noopener noreferrer" className="btn btn-primary text-sm py-1.5">
              Add to Google Calendar
            </a>
            <a href={webcal} className="btn btn-secondary text-sm py-1.5">
              Open in Apple Calendar or Outlook
            </a>
          </div>
        </div>
      ) : (
        active !== null && (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button type="button" onClick={make} disabled={busy} className="btn btn-primary text-sm py-1.5">
              <CalendarSync className="w-4 h-4" />
              {active ? 'Make a new link' : 'Make a calendar link'}
            </button>
            {active && (
              <>
                <button type="button" onClick={turnOff} disabled={busy} className="btn btn-secondary text-sm py-1.5">
                  Turn the link off
                </button>
                <span className="text-sm text-ink-3">A link is on.</span>
              </>
            )}
          </div>
        )
      )}
    </section>
  );
};
