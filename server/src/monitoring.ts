/*
 * Error monitoring with Sentry, switched on by SENTRY_DSN. Only unexpected server errors are reported (not bad
 * requests or an unreachable database), with cookies, auth headers and request bodies left out. The pages report
 * their own errors with the same DSN, which they get from /api/client-config.
 */
import * as Sentry from '@sentry/node';
import { env } from './env.js';

let started = false;

export function startMonitoring() {
  if (started || !env.sentryDsn) return;
  started = true;
  Sentry.init({
    dsn: env.sentryDsn,
    environment: env.sentryEnvironment,
    // Errors only; no performance tracing
    tracesSampleRate: 0,
    beforeSend(event) {
      if (event.request) {
        delete event.request.cookies;
        delete event.request.data;
        if (event.request.headers) {
          for (const h of Object.keys(event.request.headers)) {
            if (/^(cookie|authorization|x-hub-signature)/i.test(h)) delete event.request.headers[h];
          }
        }
      }
      return event;
    },
  });
}

/** Reports an unexpected error and waits briefly for it to be sent, as a serverless function may stop right after */
export async function reportError(err: unknown, context?: { method?: string; path?: string }) {
  if (!started) return;
  Sentry.withScope((scope) => {
    if (context) scope.setContext('request', context);
    Sentry.captureException(err);
  });
  await Sentry.flush(2000).catch(() => false);
}
