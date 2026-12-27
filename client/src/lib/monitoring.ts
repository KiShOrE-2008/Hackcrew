/*
 * Error monitoring with Sentry in the browser. Off unless the server has a SENTRY_DSN: the page asks
 * /api/client-config at start and only then loads Sentry, so a page without it downloads nothing extra.
 * Errors reported before Sentry has loaded wait for it.
 */
type SentryModule = typeof import('@sentry/react');

let sentry: SentryModule | null = null;
let waiting: unknown[] = [];

export async function startMonitoring() {
  try {
    const res = await fetch('/api/client-config');
    if (!res.ok) return;
    const { sentryDsn, environment } = (await res.json()) as { sentryDsn: string | null; environment: string };
    if (!sentryDsn) {
      waiting = [];
      return;
    }
    const mod = await import('@sentry/react');
    mod.init({
      dsn: sentryDsn,
      environment,
      // Errors only: no performance tracing or session replays
      tracesSampleRate: 0,
      beforeSend(event) {
        // Addresses can hold one-off links (invites, calendar links); keep only the path's shape
        if (event.request?.url) event.request.url = event.request.url.replace(/([?#]).*$/, '').replace(/\/[\w-]{20,}(\.ics)?/g, '/:secret');
        return event;
      },
    });
    sentry = mod;
    for (const err of waiting) mod.captureException(err);
    waiting = [];
  } catch {
    // Monitoring must never break the page
  }
}

/** Reports an error a page caught and showed (crashes and unhandled errors are reported by Sentry itself) */
export function reportError(err: unknown) {
  if (sentry) sentry.captureException(err);
  else if (waiting.length < 10) waiting.push(err);
}
