/** Signing in with Google and GitHub, and connecting or disconnecting them (mounted on authRouter, see auth.ts) */
import { Router, type Request, type Response } from 'express';
import { randomBytes } from 'node:crypto';
import { collections } from '../db.js';
import { createSession } from '../session.js';
import { currentUserId, requireUser, sessionUserId } from '../auth-middleware.js';
import { toPublicUser } from '../models.js';
import { linkOAuthToUser, signInWithOAuthProfile, type OAuthProfile, type OAuthProvider } from '../oauth-account.js';
import { env } from '../env.js';
import { issueToken } from '../tokens.js';
import { escapeHtml } from '../mailer.js';

export const oauthRouter = Router();

// --- Google and GitHub sign-in ------------------------------------------

// The Android app's deep link; sign-in from the app finishes by opening it with a one-time code
const APP_RETURN_URL = 'com.hacktrack.app://auth';
const APP_LOGIN_TTL_MS = 2 * 60 * 1000;
const isPkceChallenge = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{43}$/.test(v);

/**
 * Sends the phone's browser back to the Android app. A page with a button as well as the redirect, because
 * some browsers only open an app from a tap
 */
function returnToApp(res: Response, params: Record<string, string>) {
  const target = `${APP_RETURN_URL}?${new URLSearchParams(params)}`;
  res
    .status(200)
    .set('Cache-Control', 'no-store')
    .set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'")
    .type('html')
    .send(
      `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
        `<meta http-equiv="refresh" content="0;url=${escapeHtml(target)}"><title>Back to Hackcrew</title></head>` +
        `<body style="font-family:system-ui,sans-serif;background:#f5f6f3;color:#18213a;display:grid;place-items:center;min-height:100vh;margin:0">` +
        `<div style="text-align:center;padding:24px"><p style="font-size:18px;font-weight:600">${params.token ? 'Signed in' : 'Sign-in did not finish'}</p>` +
        `<a href="${escapeHtml(target)}" style="display:inline-block;margin-top:12px;background:#2b44c9;color:#fff;padding:12px 18px;border-radius:10px;text-decoration:none;font-weight:600">Open Hackcrew</a>` +
        `</div></body></html>`
    );
}

interface ProviderSetup {
  clientId?: string;
  clientSecret?: string;
  authorizeUrl: string;
  tokenUrl: string;
  scope: string;
  /** Reads the signed-in person from the provider; null when it has no verified email address */
  fetchProfile: (accessToken: string) => Promise<OAuthProfile | null>;
}

interface GoogleUserInfo {
  sub: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
}

interface GitHubUser {
  id: number;
  login: string;
  name?: string | null;
  avatar_url?: string;
}

interface GitHubEmail {
  email: string;
  primary: boolean;
  verified: boolean;
}

const PROVIDERS: Record<OAuthProvider, ProviderSetup> = {
  google: {
    clientId: env.googleClientId,
    clientSecret: env.googleClientSecret,
    authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    scope: 'openid email profile',
    async fetchProfile(accessToken) {
      const res = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok) throw new Error(`Google answered ${res.status}`);
      const p = (await res.json()) as GoogleUserInfo;
      if (!p.sub) throw new Error('Google sent no account id');
      if (!p.email || !p.email_verified) return null;
      return { id: p.sub, email: p.email, name: p.name, picture: p.picture };
    },
  },
  github: {
    clientId: env.githubClientId,
    clientSecret: env.githubClientSecret,
    authorizeUrl: `${env.githubOauthUrl}/login/oauth/authorize`,
    tokenUrl: `${env.githubOauthUrl}/login/oauth/access_token`,
    // The profile, and the email addresses (which may be private) with whether GitHub has verified them
    scope: 'read:user user:email',
    async fetchProfile(accessToken) {
      const headers = {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'Hackcrew',
        'X-GitHub-Api-Version': '2022-11-28',
      };
      const [userRes, emailsRes] = await Promise.all([
        fetch(`${env.githubApiUrl}/user`, { headers }),
        fetch(`${env.githubApiUrl}/user/emails`, { headers }),
      ]);
      if (!userRes.ok || !emailsRes.ok) throw new Error(`GitHub answered ${userRes.status}/${emailsRes.status}`);
      const user = (await userRes.json()) as GitHubUser;
      const emails = (await emailsRes.json()) as GitHubEmail[];
      if (!user.id) throw new Error('GitHub sent no account id');
      // Only the primary address, and only once GitHub has verified it
      const email = Array.isArray(emails) ? emails.find((e) => e.primary && e.verified)?.email : undefined;
      if (!email) return null;
      return { id: String(user.id), email, name: user.name || undefined, picture: user.avatar_url, login: user.login };
    },
  },
};

const stateCookie = (provider: OAuthProvider) => ({ name: `${provider}_oauth_state`, path: `/api/auth/${provider}` });

function providerConfig(provider: OAuthProvider) {
  const setup = PROVIDERS[provider];
  if (!setup.clientId || !setup.clientSecret) return null;
  // Must exactly match a redirect URI registered with the provider
  return { ...setup, clientId: setup.clientId, clientSecret: setup.clientSecret, redirectUri: `${env.appUrl}/api/auth/${provider}/callback` };
}

/**
 * Back to a page of the site after Google or GitHub, by way of /login, which forwards signed-in people. Going there
 * directly would make phones with the Android app open it (App Links) while the sign-in happened in the browser
 */
const siteReturn = (path: string) => `/login?next=${encodeURIComponent(path)}`;

// Starts a provider's flow: sign-in, with ?link=1 connecting it to the signed-in account, or with
// ?app=<PKCE challenge> signing in to the Android app (which opened this in the phone's browser)
const startOAuth = (provider: OAuthProvider) => async (req: Request, res: Response) => {
  const linking = req.query.link === '1';
  const appChallenge = isPkceChallenge(req.query.app) ? req.query.app : null;
  const config = providerConfig(provider);
  if (!config) {
    if (appChallenge) return returnToApp(res, { error: `${provider}_not_configured` });
    const error = `error=${provider}_not_configured`;
    res.redirect(linking ? siteReturn(`/profile?${error}`) : `/login?${error}`);
    return;
  }

  // A link request is tied to the account that started it and is checked again on the way back
  let intent = appChallenge && !linking ? `app:${appChallenge}` : 'signin';
  if (linking) {
    const userId = await sessionUserId(req);
    if (!userId) {
      res.redirect('/login');
      return;
    }
    intent = `link:${userId.toHexString()}`;
  }

  const state = randomBytes(24).toString('hex');
  const url = new URL(config.authorizeUrl);
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: 'code',
    scope: config.scope,
    state,
    // Lets someone with several accounts choose which one to use
    prompt: 'select_account',
  }).toString();

  const cookie = stateCookie(provider);
  res.cookie(cookie.name, `${state}.${intent}`, {
    httpOnly: true,
    secure: env.isProduction,
    sameSite: 'lax',
    path: cookie.path,
    maxAge: 10 * 60 * 1000,
  });
  res.redirect(url.toString());
};

// The provider redirects here after the person approves
const finishOAuth = (provider: OAuthProvider) => async (req: Request, res: Response) => {
  const cookie = stateCookie(provider);
  const [expectedState, intent = ''] = String(req.cookies?.[cookie.name] ?? '').split(/\.(.*)/s);
  const linkUserId = intent.startsWith('link:') ? intent.slice('link:'.length) : null;
  const appChallenge = intent.startsWith('app:') && isPkceChallenge(intent.slice(4)) ? intent.slice(4) : null;

  const fail = (reason: string) => {
    res.clearCookie(cookie.name, { path: cookie.path });
    if (appChallenge) return returnToApp(res, { error: reason });
    res.redirect(linkUserId ? siteReturn(`/profile?error=${reason}`) : `/login?error=${reason}`);
  };

  const config = providerConfig(provider);
  if (!config) return fail(`${provider}_not_configured`);

  const code = typeof req.query.code === 'string' ? req.query.code : null;
  const state = typeof req.query.state === 'string' ? req.query.state : null;
  if (!code || !state || !expectedState || state !== expectedState) return fail(`${provider}_failed`);

  try {
    const tokenRes = await fetch(config.tokenUrl, {
      method: 'POST',
      // GitHub answers in a form-encoded body unless asked for JSON
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({
        code,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: config.redirectUri,
        grant_type: 'authorization_code',
      }),
    });
    if (!tokenRes.ok) return fail(`${provider}_failed`);
    const { access_token: accessToken } = (await tokenRes.json()) as { access_token?: string };
    if (!accessToken) return fail(`${provider}_failed`);

    const profile = await config.fetchProfile(accessToken);
    if (!profile) return fail(`${provider}_unverified`);

    if (linkUserId) {
      // Still signed in to the same account that asked to connect?
      const userId = await sessionUserId(req);
      if (!userId || userId.toHexString() !== linkUserId) return fail(`${provider}_failed`);

      const linked = await linkOAuthToUser(provider, userId, profile);
      if ('error' in linked) return fail(linked.error);
      res.clearCookie(cookie.name, { path: cookie.path });
      res.redirect(siteReturn(`/profile?${provider}=connected`));
      return;
    }

    const result = await signInWithOAuthProfile(provider, profile);
    if ('error' in result) return fail(result.error);

    // The app's session is created inside the app, from this one-time code and the app's own secret
    if (appChallenge) {
      const code = await issueToken(result.user._id, 'app_login', APP_LOGIN_TTL_MS, { challenge: appChallenge });
      res.clearCookie(cookie.name, { path: cookie.path });
      return returnToApp(res, { token: code });
    }

    await createSession(res, result.user);
    res.clearCookie(cookie.name, { path: cookie.path });
    res.redirect(siteReturn('/dashboard'));
  } catch (err) {
    console.error(err);
    fail(`${provider}_failed`);
  }
};

const PROVIDER_NAMES: Record<OAuthProvider, string> = { google: 'Google', github: 'GitHub' };

// Disconnecting is only allowed while another way to sign in remains (a password or the other provider),
// so the account cannot be locked out
const disconnectOAuth = (provider: OAuthProvider) => async (_req: Request, res: Response) => {
  const name = PROVIDER_NAMES[provider];
  const field = provider === 'google' ? 'googleId' : 'githubId';
  const other = provider === 'google' ? 'githubId' : 'googleId';
  const { users } = await collections();
  const current = await users.findOne({ _id: currentUserId(res) });
  if (!current?.[field]) {
    res.status(400).json({ error: `${name} is not connected to this account.` });
    return;
  }
  const user = await users.findOneAndUpdate(
    { _id: current._id, [field]: { $exists: true }, $or: [{ passwordHash: { $exists: true } }, { [other]: { $exists: true } }] },
    { $unset: { [field]: '' } },
    { returnDocument: 'after' }
  );
  if (!user) {
    res.status(400).json({
      error: `${name} can only be disconnected while you have another way to sign in (a password or ${
        PROVIDER_NAMES[provider === 'google' ? 'github' : 'google']
      }), or you would be locked out.`,
    });
    return;
  }
  res.json({ user: toPublicUser(user) });
};

for (const provider of Object.keys(PROVIDERS) as OAuthProvider[]) {
  oauthRouter.get(`/${provider}`, startOAuth(provider));
  oauthRouter.get(`/${provider}/callback`, finishOAuth(provider));
  oauthRouter.delete(`/${provider}`, requireUser('Not signed in'), disconnectOAuth(provider));
}
