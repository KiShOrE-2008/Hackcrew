/*
 * Talking to Firebase without its SDK: Google access tokens from the service account (for FCM and the admin
 * Auth API), and the Firebase Authentication calls Hackcrew uses to have Firebase send verification and
 * password reset emails for free.
 *
 * Accounts stay in MongoDB. Each one gets a Firebase user with the same id, made on first use, only so Firebase
 * has an address to email. Its links come back to /auth-action, which tells this server what was confirmed.
 */
import { importPKCS8, SignJWT } from 'jose';
import { env } from './env.js';

const TIMEOUT_MS = 8000;
const IDENTITY = 'https://identitytoolkit.googleapis.com/v1';

const tokens = new Map<string, { value: string; expiresAt: number }>();

/** A Google OAuth access token for the service account, for the given scope; kept until shortly before it expires */
export async function googleAccessToken(scope: string) {
  const cached = tokens.get(scope);
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.value;
  const account = env.firebaseServiceAccount!;
  const tokenUrl = env.googleTokenUrl || account.token_uri || 'https://oauth2.googleapis.com/token';
  const key = await importPKCS8(account.private_key, 'RS256');
  const assertion = await new SignJWT({ scope })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(account.client_email)
    .setAudience(tokenUrl)
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(key);
  const res = await fetch(tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Google sign-in for Firebase answered ${res.status}`);
  const body = (await res.json()) as { access_token: string; expires_in: number };
  tokens.set(scope, { value: body.access_token, expiresAt: Date.now() + body.expires_in * 1000 });
  return body.access_token;
}

// --- Firebase Authentication emails ----------------------------------------------------------------------------

/** Whether Firebase can send the verification and reset emails: it needs the Web API key and the service account */
export const firebaseEmailsReady = () => Boolean(env.firebaseWebApiKey && env.firebaseServiceAccount);

/** Whether Firebase sends them: when asked to (AUTH_EMAILS=firebase), or by default when no email service is set up */
export const useFirebaseEmails = () =>
  firebaseEmailsReady() && (env.authEmails === 'firebase' || (env.authEmails !== 'own' && env.emailTransport === 'log'));

export class FirebaseAuthError extends Error {
  constructor(public code: string) {
    super(code);
  }
}

/** Calls a Firebase Auth REST endpoint with the Web API key; Firebase's error code becomes a FirebaseAuthError */
async function identity<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${IDENTITY}/${path}?key=${encodeURIComponent(env.firebaseWebApiKey!)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const json = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!res.ok) throw new FirebaseAuthError(json.error?.message?.split(' ')[0] ?? `HTTP_${res.status}`);
  return json;
}

/** Admin calls (look up, delete) with the service account's token */
async function admin<T>(path: string, body: unknown): Promise<T> {
  const project = env.firebaseServiceAccount!.project_id;
  const res = await fetch(`${IDENTITY}/projects/${project}/${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${await googleAccessToken('https://www.googleapis.com/auth/identitytoolkit')}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const json = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!res.ok) throw new FirebaseAuthError(json.error?.message?.split(' ')[0] ?? `HTTP_${res.status}`);
  return json;
}

/** Signs in to Firebase as the user with this id (creating them if new); returns their ID token */
async function idTokenFor(uid: string) {
  const account = env.firebaseServiceAccount!;
  const key = await importPKCS8(account.private_key, 'RS256');
  const customToken = await new SignJWT({ uid })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(account.client_email)
    .setSubject(account.client_email)
    .setAudience('https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit')
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(key);
  const { idToken } = await identity<{ idToken: string }>('accounts:signInWithCustomToken', { token: customToken, returnSecureToken: true });
  return idToken;
}

/**
 * Makes sure the Firebase user for this account exists and has its current email address. Signing in with a
 * custom token creates the user the first time; the address is set with the admin API, because Firebase does
 * not let a user change their own address without confirming it first (its email enumeration protection)
 */
export async function syncFirebaseUser(uid: string, email: string) {
  const idToken = await idTokenFor(uid);
  const { users } = await admin<{ users?: { email?: string }[] }>('accounts:lookup', { localId: [uid] });
  if (users?.[0]?.email !== email) await admin('accounts:update', { localId: uid, email, emailVerified: false });
  return idToken;
}

/** Firebase emails this account a link to confirm its address */
export async function sendFirebaseVerification(uid: string, email: string) {
  const idToken = await syncFirebaseUser(uid, email);
  await identity('accounts:sendOobCode', { requestType: 'VERIFY_EMAIL', idToken });
}

/** Firebase emails a link to reset the password (Hackcrew's password; the link comes back to /auth-action) */
export async function sendFirebasePasswordReset(uid: string, email: string) {
  await syncFirebaseUser(uid, email);
  await identity('accounts:sendOobCode', { requestType: 'PASSWORD_RESET', email });
}

/** Confirms the address from a verification link; returns the Firebase user id (Hackcrew's account id) */
export async function applyFirebaseVerification(oobCode: string) {
  const result = await identity<{ localId?: string; email?: string; emailVerified?: boolean }>('accounts:update', { oobCode });
  if (!result.emailVerified) throw new FirebaseAuthError('NOT_VERIFIED');
  return { uid: result.localId, email: result.email };
}

/** Checks a reset link without using it up; returns the address it is for */
export async function checkFirebaseReset(oobCode: string) {
  return (await identity<{ email: string }>('accounts:resetPassword', { oobCode })).email;
}

/**
 * Uses up a reset link so it cannot be used again; returns the address it was for. The password Firebase keeps
 * is random and never used: Hackcrew checks its own
 */
export async function consumeFirebaseReset(oobCode: string) {
  const newPassword = crypto.randomUUID() + crypto.randomUUID();
  return (await identity<{ email: string }>('accounts:resetPassword', { oobCode, newPassword })).email;
}

/** Whether Firebase has seen this account confirm its address (used when its own page handled the link) */
export async function firebaseSaysVerified(uid: string) {
  const { users } = await admin<{ users?: { emailVerified?: boolean }[] }>('accounts:lookup', { localId: [uid] });
  return Boolean(users?.[0]?.emailVerified);
}

/** Removes the Firebase user when the Hackcrew account is deleted, so the address can be used again */
export async function deleteFirebaseUser(uid: string) {
  await admin('accounts:delete', { localId: uid }).catch((err) => {
    if (!(err instanceof FirebaseAuthError && err.code === 'USER_NOT_FOUND')) throw err;
  });
}
