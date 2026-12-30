import { config } from 'dotenv';
import { fileURLToPath } from 'node:url';

// Environment lives in the repo root (.env.local first, then .env), shared with nothing else
const root = fileURLToPath(new URL('../../', import.meta.url));
config({ path: [`${root}.env.local`, `${root}.env`], quiet: true });

const isProduction = process.env.NODE_ENV === 'production';

/**
 * Which service sends email: EMAIL_TRANSPORT when set to log, brevo or resend; otherwise whichever API key
 * is present (Brevo first). With no usable key, emails are printed to the server log instead
 */
function emailTransport(): 'log' | 'brevo' | 'resend' {
  const chosen = process.env.EMAIL_TRANSPORT;
  if (chosen === 'log') return 'log';
  if (chosen === 'brevo') return process.env.BREVO_API_KEY ? 'brevo' : 'log';
  if (chosen === 'resend') return process.env.RESEND_API_KEY ? 'resend' : 'log';
  if (process.env.BREVO_API_KEY) return 'brevo';
  if (process.env.RESEND_API_KEY) return 'resend';
  return 'log';
}

export interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
  token_uri?: string;
}

/** FIREBASE_SERVICE_ACCOUNT as pasted from the Firebase console's JSON file, or that JSON base64-encoded */
function parseServiceAccount(raw: string | undefined): ServiceAccount | null {
  if (!raw?.trim()) return null;
  try {
    const text = raw.trim().startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
    const json = JSON.parse(text) as ServiceAccount;
    if (!json.project_id || !json.client_email || !json.private_key) throw new Error('missing fields');
    return json;
  } catch (err) {
    console.error(`FIREBASE_SERVICE_ACCOUNT could not be read (${err instanceof Error ? err.message : err}); app notifications are off.`);
    return null;
  }
}

/** GITHUB_APP_PRIVATE_KEY as the downloaded .pem file's text (line breaks may be written as \\n), or base64-encoded */
function parsePrivateKey(raw: string | undefined) {
  const value = raw?.trim();
  if (!value) return undefined;
  const pem = value.startsWith('-----') ? value.replace(/\\n/g, '\n') : Buffer.from(value, 'base64').toString('utf8');
  if (pem.includes('PRIVATE KEY-----')) return pem;
  console.error('GITHUB_APP_PRIVATE_KEY could not be read; connecting GitHub repositories is off.');
  return undefined;
}

export const env = {
  // Hosts set PORT in production; in development the API keeps its own port so it never collides with Vite
  port: Number(isProduction ? process.env.PORT : process.env.API_PORT) || 4000,
  isProduction,
  // Public URL of the app (the Vite dev server in development); used for links in emails and the Google and GitHub redirects
  // URI. On Vercel it defaults to the project's production address
  appUrl: (
    process.env.APP_URL ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : 'http://localhost:5173')
  ).replace(/\/$/, ''),
  mongoUri: process.env.MONGODB_URI,
  mongoDb: process.env.MONGODB_DB || 'hacktrack',
  sessionSecret: process.env.SESSION_SECRET,
  googleClientId: process.env.GOOGLE_CLIENT_ID,
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET,
  githubClientId: process.env.GITHUB_CLIENT_ID,
  githubClientSecret: process.env.GITHUB_CLIENT_SECRET,
  // Email: sent through Brevo or Resend when its API key is set, otherwise printed to the server log
  resendApiKey: process.env.RESEND_API_KEY,
  brevoApiKey: process.env.BREVO_API_KEY,
  brevoApiUrl: (process.env.BREVO_API_URL || 'https://api.brevo.com/v3').replace(/\/$/, ''),
  // "Name <address>". With Brevo the address must be a sender verified in your Brevo account
  emailFrom: process.env.EMAIL_FROM || 'Hackcrew <onboarding@resend.dev>',
  emailTransport: emailTransport(),
  // Whether mail to any address arrives (locally it is printed instead); changing your email needs it
  canSendMail: emailTransport() !== 'log' || !isProduction,
  // Protects POST /api/cron/reminders for hosts that run scheduled jobs
  cronSecret: process.env.CRON_SECRET,
  // Who can open the admin page: comma-separated emails of verified accounts; nobody without it
  adminEmails: (process.env.ADMIN_EMAILS ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean),
  // Sentry, for errors from the server and the pages; nothing is reported without it
  sentryDsn: process.env.SENTRY_DSN?.trim() || undefined,
  sentryEnvironment: process.env.SENTRY_ENVIRONMENT || process.env.VERCEL_ENV || (isProduction ? 'production' : 'development'),
  // Vercel Blob, for files on tasks and cards; uploads are off without it
  blobToken: process.env.BLOB_READ_WRITE_TOKEN?.trim() || undefined,
  // GitHub API for project repositories. A token is optional: it raises the limit from 60 to 5,000 requests an hour
  githubApiUrl: (process.env.GITHUB_API_URL || 'https://api.github.com').replace(/\/$/, ''),
  githubToken: process.env.GITHUB_TOKEN,
  // GitHub App (optional): lets people pick their own repositories, private ones included. Not the sign-in OAuth app
  githubAppSlug: process.env.GITHUB_APP_SLUG?.trim(),
  githubAppClientId: process.env.GITHUB_APP_CLIENT_ID?.trim(),
  githubAppClientSecret: process.env.GITHUB_APP_CLIENT_SECRET?.trim(),
  githubAppPrivateKey: parsePrivateKey(process.env.GITHUB_APP_PRIVATE_KEY),
  githubAppWebhookSecret: process.env.GITHUB_APP_WEBHOOK_SECRET?.trim(),
  // Web push (browsers): a VAPID key pair, made once with `npx web-push generate-vapid-keys`
  vapidPublicKey: process.env.VAPID_PUBLIC_KEY,
  vapidPrivateKey: process.env.VAPID_PRIVATE_KEY,
  // Who push services contact about these notifications: a mailto: address or the site's https address
  vapidSubject: process.env.VAPID_SUBJECT,
  // Android app (Firebase Cloud Messaging): the Firebase service account key, as JSON or base64-encoded JSON
  firebaseServiceAccount: parseServiceAccount(process.env.FIREBASE_SERVICE_ACCOUNT),
  // Firebase Authentication can send the verification and password reset emails for free (see README):
  // the project's Web API key (Firebase console -> Project settings -> General). Needs the service account too
  firebaseWebApiKey: process.env.FIREBASE_WEB_API_KEY,
  // Who sends those two emails: firebase, or own (Brevo/Resend). Default: Firebase when it is set up and no
  // email service is
  authEmails: process.env.AUTH_EMAILS,
  // Telegram bot: the token @BotFather gives. The API address is only changed for tests
  telegramBotToken: process.env.TELEGRAM_BOT_TOKEN?.trim(),
  telegramApiUrl: (process.env.TELEGRAM_API_URL || 'https://api.telegram.org').replace(/\/$/, ''),
  // Discord bot: both from the app's pages on discord.com/developers. The API address is only changed for tests
  discordBotToken: process.env.DISCORD_BOT_TOKEN?.trim(),
  discordPublicKey: process.env.DISCORD_PUBLIC_KEY?.trim(),
  discordApiUrl: (process.env.DISCORD_API_URL || 'https://discord.com/api/v10').replace(/\/$/, ''),
  // AI helpers, through Groq (console.groq.com); off without a key. The first model is used, the next ones when it
  // has reached its free limit. The API address is only changed for tests
  groqApiKey: process.env.GROQ_API_KEY?.trim(),
  groqModels: (process.env.GROQ_MODELS || 'openai/gpt-oss-120b,openai/gpt-oss-20b')
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean),
  groqApiUrl: (process.env.GROQ_API_URL || 'https://api.groq.com/openai/v1').replace(/\/$/, ''),
  // Where Unstop events are read from; only changed for tests
  unstopUrl: (process.env.UNSTOP_URL || 'https://unstop.com').replace(/\/$/, ''),
  // For tests only: a stand-in for Google's token and FCM endpoints, and push endpoints on any host
  fcmApiUrl: (process.env.FCM_API_URL || 'https://fcm.googleapis.com').replace(/\/$/, ''),
  googleTokenUrl: process.env.GOOGLE_TOKEN_URL,
  // For tests only: a stand-in for github.com's sign-in pages (the API address is GITHUB_API_URL above)
  githubOauthUrl: (process.env.GITHUB_OAUTH_URL || 'https://github.com').replace(/\/$/, ''),
  allowAnyPushEndpoint: !isProduction && process.env.PUSH_ALLOW_ANY_ENDPOINT === 'true',
  // For tests only: lets the submission check open links on this computer
  linkCheckAllowLocal: !isProduction && process.env.LINK_CHECK_ALLOW_LOCAL === 'true',
  // How often the server itself checks for reminder emails to send; 0 turns the built-in check off
  reminderIntervalMinutes: Number(process.env.REMINDER_INTERVAL_MINUTES ?? 15),
};
