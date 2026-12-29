import './env.js';
import express, { type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { env } from './env.js';
import { describeMongoUri, isDbUnreachable } from './db.js';
import { authRouter } from './routes/auth.js';
import { hackathonsRouter } from './routes/hackathons.js';
import { invitesRouter } from './routes/invites.js';
import { notificationsRouter } from './routes/notifications.js';
import { cronRouter } from './routes/cron.js';
import { profileRouter } from './routes/profile.js';
import { eventsRouter } from './routes/events.js';
import { commentsRouter } from './routes/comments.js';
import { calendarRouter } from './routes/calendar.js';
import { reportError } from './monitoring.js';
import { filesRouter } from './routes/files.js';
import { adminRouter } from './routes/admin.js';
import { showcaseRouter, showcaseSettingsRouter } from './routes/showcase.js';
import { chatRouter } from './routes/chat.js';
import { moneyRouter } from './routes/money.js';
import { joinLinkRouter } from './routes/join-link.js';
import { availabilityRouter } from './routes/availability.js';
import { submissionCheckRouter } from './routes/submission-check.js';
import { certificatesRouter } from './routes/certificates.js';
import { searchRouter } from './routes/search.js';
import { leaderboardRouter } from './routes/leaderboard.js';
import { friendsRouter } from './routes/friends.js';
import { githubRouter, githubWebhookRouter } from './routes/github.js';
import { projectsRouter } from './routes/projects.js';
import { pushRouter } from './routes/push.js';
import { telegramRouter, telegramWebhookRouter } from './routes/telegram.js';
import { discordChannelRouter, discordProjectChannelRouter, discordRouter, discordWebhookRouter } from './routes/discord.js';
import { aiRouter } from './routes/ai.js';
import { importEventRouter } from './routes/import-event.js';
import { apiRateLimit } from './rate-limit.js';
import { sharePreview } from './share-preview.js';

/** The whole app: API routes, and in production the built React site. Started by index.ts, or run by Vercel */
export const app = express();
app.disable('x-powered-by');
// Hosting platforms put a proxy in front of the app; trust it so req.ip is the visitor's address
if (env.isProduction) app.set('trust proxy', 1);
app.use('/api/github/webhook', githubWebhookRouter);
app.use('/api/discord/interactions', discordWebhookRouter);
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

app.use('/api/telegram/webhook', telegramWebhookRouter);
// An overall cap on API requests; sign-in, sign-up and emails have stricter limits of their own
app.use('/api', apiRateLimit);
app.use('/api/auth', authRouter);
app.use('/api/hackathons', hackathonsRouter);
app.use('/api/hackathons', moneyRouter);
app.use('/api/hackathons', joinLinkRouter);
app.use('/api/hackathons', availabilityRouter);
app.use('/api/hackathons', submissionCheckRouter);
app.use('/api/hackathons', discordChannelRouter);
app.use('/api/certificates', certificatesRouter);
app.use('/api/search', searchRouter);
app.use('/api/events', eventsRouter);
app.use('/api/comments', commentsRouter);
app.use('/api/chat', chatRouter);
app.use('/api/calendar', calendarRouter);
app.use('/api/files', filesRouter);
app.use('/api/admin', adminRouter);
app.use('/api/invites', invitesRouter);
app.use('/api/notifications', notificationsRouter);
app.use('/api/profile', profileRouter);
app.use('/api/friends', friendsRouter);
app.use('/api/friends', leaderboardRouter);
app.use('/api/projects', projectsRouter);
app.use('/api/projects', showcaseSettingsRouter);
app.use('/api/projects', discordProjectChannelRouter);
app.use('/api/showcase', showcaseRouter);
app.use('/api/github', githubRouter);
app.use('/api/push', pushRouter);
app.use('/api/telegram', telegramRouter);
app.use('/api/discord', discordRouter);
app.use('/api/ai', aiRouter);
app.use('/api/import-event', importEventRouter);
app.use('/api/cron', cronRouter);
// Settings the pages need at start: the public Sentry DSN, when error monitoring is on
app.get('/api/client-config', (_req, res) => {
  res.set('Cache-Control', 'public, max-age=300').json({ sentryDsn: env.sentryDsn ?? null, environment: env.sentryEnvironment });
});
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// Shared profile, project and invite links: the page with their own link preview (see share-preview.ts)
app.get(['/u/:handle', '/invite/:token', '/p/:projectId'], sharePreview);

// In production the built React app is served from the same origin as the API
const clientDist = fileURLToPath(new URL('../../client/dist/', import.meta.url));
if (env.isProduction && existsSync(clientDist)) {
  app.use(
    express.static(clientDist, {
      // .well-known/assetlinks.json, which lets the Android app open links to this site
      dotfiles: 'allow',
      setHeaders(res, filePath) {
        // Built code has the content hash in its name, so it never changes; everything else (the page, sw.js,
        // the manifest) is checked on every load so a new deploy reaches people straight away
        res.setHeader(
          'Cache-Control',
          /[\\/]assets[\\/]/.test(filePath) ? 'public, max-age=31536000, immutable' : 'no-cache'
        );
        if (filePath.endsWith('.apk')) {
          res.setHeader('Content-Type', 'application/vnd.android.package-archive');
          res.setHeader('Content-Disposition', 'attachment; filename="Hackcrew.apk"');
        }
      },
    })
  );
  // Any other path is a client-side route
  app.get('/{*path}', (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile('index.html', { root: clientDist });
  });
}

// Express 5 forwards errors thrown in async handlers here
app.use(async (err: unknown, req: Request, res: Response, _next: NextFunction) => {
  if (isDbUnreachable(err)) {
    console.error(`Cannot reach MongoDB at ${describeMongoUri()}. Start it with "npm run db" or fix MONGODB_URI.`);
    res.status(503).json({
      error: 'The app cannot reach its database right now. If you are running it locally, start MongoDB and try again.',
    });
    return;
  }
  // Body parser errors: too large, or not valid JSON
  const type = (err as { type?: string })?.type;
  if (type === 'entity.too.large') {
    res.status(413).json({ error: 'That is too much data to send at once. Shorten it and try again.' });
    return;
  }
  if (type === 'entity.parse.failed') {
    res.status(400).json({ error: 'The request could not be read. Reload the page and try again.' });
    return;
  }
  console.error(err);
  const status500 = ((err as { status?: number })?.status ?? 500) >= 500;
  if (status500) await reportError(err, { method: req.method, path: req.path });
  const message =
    err instanceof Error && /MONGODB_URI|SESSION_SECRET/.test(err.message)
      ? err.message
      : 'Something went wrong on the server. Check the server logs for details.';
  const status = (err as { status?: number })?.status ?? 500;
  res.status(status >= 400 && status < 500 ? status : 500).json({
    error: status >= 400 && status < 500 ? 'Invalid request.' : message,
  });
});
