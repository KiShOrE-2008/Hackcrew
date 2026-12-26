import { Router, type Request, type Response } from 'express';
import { ObjectId } from 'mongodb';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { collections } from '../db.js';
import { createSession, deleteSession } from '../session.js';
import { currentUserId, requireUser, sessionUserId } from '../auth-middleware.js';
import { toHackathonDocs, toPublicUser, type UserDoc } from '../models.js';
import { safeTimeZone } from '../heatmap-svg.js';
import { buildSampleHackathons, buildSampleProject } from '../sample-data.js';
import { linkOAuthToUser, signInWithOAuthProfile, type OAuthProfile, type OAuthProvider } from '../oauth-account.js';
import { forgetGitHubConnection } from '../github-app.js';
import { env } from '../env.js';
import { sendMail } from '../mailer.js';
import { passwordResetEmail, verificationEmail } from '../emails.js';
import { consumeAppLogin, consumeToken, issueToken } from '../tokens.js';
import { escapeHtml } from '../mailer.js';
import { insertUserWithUsername, isDuplicateUsername, isUsernameTaken, usernameSchema } from '../usernames.js';
import { check, clear, clientIp, hit, limitByIp, tooMany, type Limit } from '../rate-limit.js';
import {
  applyFirebaseVerification,
  checkFirebaseReset,
  consumeFirebaseReset,
  deleteFirebaseUser,
  FirebaseAuthError,
  firebaseEmailsReady,
  firebaseSaysVerified,
  sendFirebasePasswordReset,
  sendFirebaseVerification,
  useFirebaseEmails,
} from '../firebase.js';

export const authRouter = Router();

/** How an account without a password signs in, for messages: "Google", "GitHub" or "Google or GitHub" */
function signInProviders(user: UserDoc) {
  const names = [user.googleId && 'Google', user.githubId && 'GitHub'].filter(Boolean);
  return names.length ? names.join(' or ') : 'Google or GitHub';
}

// --- Rate limits ------------------------------------------------------------
// Counted per network address (IP) and per account. Per-IP limits are generous because everyone at a hackathon
// venue may share one Wi-Fi address

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
// Wrong passwords: from one network for one account, for one account from anywhere, and from one network overall
const LOGIN_FAILS_ACCOUNT_IP: Limit = { name: 'login-account-ip', max: 10, windowMs: 15 * MINUTE };
const LOGIN_FAILS_ACCOUNT: Limit = { name: 'login-account', max: 50, windowMs: HOUR };
const LOGIN_FAILS_IP: Limit = { name: 'login-ip', max: 100, windowMs: 15 * MINUTE };
const PASSWORD_CHANGE_FAILS: Limit = { name: 'password-change', max: 10, windowMs: 15 * MINUTE };
const SIGNUPS_IP: Limit = { name: 'signup-ip', max: 30, windowMs: HOUR };
const RESET_REQUESTS_IP: Limit = { name: 'forgot-ip', max: 20, windowMs: HOUR };
// Verification and reset emails to one address, so the endpoints can't be used to flood an inbox
const EMAILS_ADDRESS: Limit = { name: 'email', max: 5, windowMs: HOUR };
// Emailed links and app sign-in codes, against guessing
const LINK_TRIES_IP: Limit = { name: 'link-ip', max: 30, windowMs: 15 * MINUTE };
// Demo accounts, so the button can't be used to fill the database
const DEMOS_IP: Limit = { name: 'demo-ip', max: 30, windowMs: HOUR };

const signupSchema = z.object({
  name: z.string().trim().min(1, 'Enter your name').max(100),
  email: z.email('Enter a valid email address').trim().toLowerCase(),
  password: z.string().min(8, 'Use at least 8 characters for your password').max(200),
  // Optional: one is made from the name when it is left out
  username: usernameSchema.optional(),
});

// "login" is an email or a username; "email" is still accepted from older clients
const loginSchema = z
  .object({
    login: z.string().trim().toLowerCase().max(320).optional(),
    email: z.string().trim().toLowerCase().max(320).optional(),
    password: z.string().min(1, 'Enter your password').max(200),
  })
  .transform(({ login, email, password }) => ({ login: login || email || '', password }))
  .refine((v) => v.login.length > 0, 'Enter your email or username');

authRouter.post('/signup', limitByIp(SIGNUPS_IP, 'Too many new accounts from this network'), async (req, res) => {
  const parsed = signupSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0].message });
    return;
  }

  const { name, email, password, username } = parsed.data;
  const { users } = await collections();

  const existing = await users.findOne({ email });
  if (existing) {
    res.status(409).json({
      error: existing.passwordHash
        ? 'An account with this email already exists. Sign in instead.'
        : `This email is linked to a ${signInProviders(existing)} account. Continue with ${signInProviders(existing)} instead.`,
    });
    return;
  }
  if (username && (await isUsernameTaken(username))) {
    res.status(409).json({ error: `The username ${username} is taken. Try another.` });
    return;
  }

  let user: UserDoc = {
    _id: new ObjectId(),
    email,
    name,
    passwordHash: await bcrypt.hash(password, 12),
    // Nothing proves the person owns this address yet
    emailVerified: false,
    createdAt: new Date(),
  };
  try {
    user = await insertUserWithUsername(user, username);
  } catch (err) {
    if (!isDuplicateUsername(err)) throw err;
    res.status(409).json({ error: `The username ${username} is taken. Try another.` });
    return;
  }
  await createSession(res, user);
  await sendVerification(user);
  res.status(201).json({ user: toPublicUser(user) });
});

authRouter.post('/login', async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0].message });
    return;
  }

  const { login, password } = parsed.data;
  const { users } = await collections();
  // "@name" and "name" are usernames; anything else with an @ is an email address
  const id = login.replace(/^@/, '');
  const ip = clientIp(req);
  const accountIp = `${id}|${ip}`;

  // Checked before the password, so a blocked guess learns nothing
  const blocked = (
    await Promise.all([check(LOGIN_FAILS_ACCOUNT_IP, accountIp), check(LOGIN_FAILS_ACCOUNT, id), check(LOGIN_FAILS_IP, ip)])
  ).filter((r) => !r.allowed);
  if (blocked.length > 0) {
    tooMany(res, Math.max(...blocked.map((r) => r.retryAfter)), 'Too many failed sign-in attempts');
    return;
  }

  const user = await users.findOne(id.includes('@') ? { email: id } : { handle: id });

  if (user && !user.passwordHash) {
    res.status(400).json({ error: `This account uses ${signInProviders(user)} sign-in. Continue with ${signInProviders(user)} instead.` });
    return;
  }
  if (!user || !(await bcrypt.compare(password, user.passwordHash!))) {
    await Promise.all([hit(LOGIN_FAILS_ACCOUNT_IP, accountIp), hit(LOGIN_FAILS_ACCOUNT, id), hit(LOGIN_FAILS_IP, ip)]);
    res.status(401).json({ error: 'Email, username or password is incorrect.' });
    return;
  }

  await clear(LOGIN_FAILS_ACCOUNT_IP, accountIp);
  await createSession(res, user);
  res.json({ user: toPublicUser(user) });
});

// --- Email verification and password reset ---------------------------------

const VERIFY_TTL_MS = 2 * 24 * 60 * 60 * 1000;
const RESET_TTL_MS = 60 * 60 * 1000;
const allowEmailTo = async (address: string) => (await hit(EMAILS_ADDRESS, address)).allowed;

async function sendVerification(user: UserDoc) {
  if (user.isDemo || user.emailVerified || !(await allowEmailTo(user.email))) return false;
  if (useFirebaseEmails()) {
    try {
      await sendFirebaseVerification(user._id.toHexString(), user.email);
      return true;
    } catch (err) {
      console.error('Firebase could not send the verification email:', err instanceof Error ? err.message : err);
      return false;
    }
  }
  const token = await issueToken(user._id, 'verify_email', VERIFY_TTL_MS);
  return sendMail(verificationEmail(user.email, user.name, token));
}

const tokenSchema = z.object({ token: z.string().min(10).max(200) });
const resetSchema = z.object({
  token: z.string().min(10).max(200),
  newPassword: z.string().min(8, 'Use at least 8 characters for your new password').max(200),
});
const forgotSchema = z.object({ email: z.email('Enter a valid email address').trim().toLowerCase() });

// Send the verification link again
authRouter.post('/resend-verification', requireUser('Not signed in'), async (_req, res) => {
  const { users } = await collections();
  const user = await users.findOne({ _id: currentUserId(res) });
  if (!user || user.emailVerified) {
    res.json({ ok: true, alreadyVerified: Boolean(user?.emailVerified) });
    return;
  }
  if (!(await sendVerification(user))) {
    res.status(429).json({ error: 'A link was sent recently. Check your inbox or try again in an hour.' });
    return;
  }
  res.json({ ok: true });
});

// Confirm the email address from the link; works whether or not the person is signed in
authRouter.post('/verify-email', limitByIp(LINK_TRIES_IP), async (req, res) => {
  const parsed = tokenSchema.safeParse(req.body);
  const userId = parsed.success ? await consumeToken(parsed.data.token, 'verify_email') : null;
  if (!userId) {
    res.status(400).json({ error: 'This link is invalid, already used or expired. Sign in and use "Send the link again" at the top of the page.' });
    return;
  }
  const { users } = await collections();
  await users.updateOne({ _id: userId }, { $set: { emailVerified: true } });
  res.json({ ok: true });
});

// Always answers the same way, so it cannot be used to find out which emails have accounts
authRouter.post('/forgot-password', limitByIp(RESET_REQUESTS_IP, 'Too many reset requests from this network'), async (req, res) => {
  const parsed = forgotSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0].message });
    return;
  }
  const { users } = await collections();
  const user = await users.findOne({ email: parsed.data.email });
  if (user && !user.isDemo && (await allowEmailTo(user.email))) {
    if (useFirebaseEmails()) {
      await sendFirebasePasswordReset(user._id.toHexString(), user.email).catch((err) =>
        console.error('Firebase could not send the reset email:', err instanceof Error ? err.message : err)
      );
    } else {
      const token = await issueToken(user._id, 'reset_password', RESET_TTL_MS);
      await sendMail(passwordResetEmail(user.email, user.name, token));
    }
  }
  res.json({ ok: true });
});

// --- Links in Firebase's emails ---------------------------------------------
// Firebase's verification and reset emails link to /auth-action, which sends their one-time code here

const firebaseActionSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('verifyEmail'), oobCode: z.string().min(10).max(500) }),
  z.object({ mode: z.literal('checkReset'), oobCode: z.string().min(10).max(500) }),
  z.object({
    mode: z.literal('resetPassword'),
    oobCode: z.string().min(10).max(500),
    newPassword: z.string().min(8, 'Use at least 8 characters for your new password').max(200),
  }),
]);

const FIREBASE_LINK_ERRORS: Record<string, string> = {
  EXPIRED_OOB_CODE: 'This link has expired. Ask for a new one.',
  INVALID_OOB_CODE: 'This link is invalid or was already used. Ask for a new one.',
  USER_DISABLED: 'This account is disabled.',
};

/** "a•••@gmail.com", so the reset page can say which account without showing the whole address */
const maskEmail = (email: string) => email.replace(/^(.)[^@]*(@.*)$/, (_m, first, domain) => `${first}•••${domain}`);

authRouter.post('/firebase-action', limitByIp(LINK_TRIES_IP), async (req, res) => {
  const parsed = firebaseActionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0].message });
    return;
  }
  const { users, tokens } = await collections();
  try {
    if (parsed.data.mode === 'verifyEmail') {
      const { uid, email } = await applyFirebaseVerification(parsed.data.oobCode);
      // Firebase users have the Hackcrew account's id; the address must still be the account's current one
      const filter = uid && ObjectId.isValid(uid) ? { _id: new ObjectId(uid), email } : { email };
      const updated = await users.updateOne(filter, { $set: { emailVerified: true } });
      if (updated.matchedCount === 0) {
        res.status(400).json({ error: 'This link is for an address that is no longer on a Hackcrew account.' });
        return;
      }
      res.json({ ok: true });
      return;
    }
    if (parsed.data.mode === 'checkReset') {
      res.json({ email: maskEmail(await checkFirebaseReset(parsed.data.oobCode)) });
      return;
    }
    // Using the link up first, so it works only once, then setting Hackcrew's own password
    const email = await consumeFirebaseReset(parsed.data.oobCode);
    const user = await users.findOneAndUpdate(
      { email },
      { $set: { passwordHash: await bcrypt.hash(parsed.data.newPassword, 12), emailVerified: true }, $inc: { sessionVersion: 1 } },
      { returnDocument: 'after' }
    );
    if (!user) {
      res.status(400).json({ error: 'This account no longer exists.' });
      return;
    }
    await tokens.deleteMany({ userId: user._id, purpose: { $in: ['verify_email', 'reset_password'] } });
    await createSession(res, user);
    res.json({ user: toPublicUser(user) });
  } catch (err) {
    if (err instanceof FirebaseAuthError) {
      res.status(400).json({ error: FIREBASE_LINK_ERRORS[err.code] ?? 'This link did not work. Ask for a new one.' });
      return;
    }
    throw err;
  }
});

// Set a new password from the emailed link. This also proves the email, and signs out every other session
authRouter.post('/reset-password', limitByIp(LINK_TRIES_IP), async (req, res) => {
  const parsed = resetSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0].message });
    return;
  }
  const userId = await consumeToken(parsed.data.token, 'reset_password');
  if (!userId) {
    res.status(400).json({ error: 'This reset link is invalid, already used or expired. Ask for a new one.' });
    return;
  }
  const { users, tokens } = await collections();
  const user = await users.findOneAndUpdate(
    { _id: userId },
    {
      $set: { passwordHash: await bcrypt.hash(parsed.data.newPassword, 12), emailVerified: true },
      $inc: { sessionVersion: 1 },
    },
    { returnDocument: 'after' }
  );
  if (!user) {
    res.status(400).json({ error: 'This account no longer exists.' });
    return;
  }
  await tokens.deleteMany({ userId, purpose: 'verify_email' });
  await createSession(res, user);
  res.json({ user: toPublicUser(user) });
});

// --- Demo sign-in ---------------------------------------------------------

const DEMO_HOURS = 24;

// Signs the visitor into a private, throwaway account filled with sample hackathons
authRouter.post('/demo', limitByIp(DEMOS_IP, 'Too many demo sessions from this network'), async (req, res) => {

  const expiresAt = new Date(Date.now() + DEMO_HOURS * 60 * 60 * 1000);
  const draft: UserDoc = {
    _id: new ObjectId(),
    // Unique placeholder address; demo accounts cannot sign in with a password
    email: `demo-${randomBytes(6).toString('hex')}@demo.hackcrew.invalid`,
    name: 'Demo user',
    isDemo: true,
    expiresAt,
    createdAt: new Date(),
  };

  const { hackathons, projects } = await collections();
  const user = await insertUserWithUsername(draft);
  const sampleHackathons = toHackathonDocs(
    buildSampleHackathons({ userId: user._id.toHexString(), name: user.name, email: '' }),
    user._id,
    expiresAt
  );
  await hackathons.insertMany(sampleHackathons);
  await projects.insertOne(buildSampleProject(user._id, user.name, sampleHackathons[0]?._id ?? null, expiresAt));
  await createSession(res, user, expiresAt);
  res.status(201).json({ user: toPublicUser(user) });
});

authRouter.post('/logout', (_req, res) => {
  deleteSession(res);
  res.json({ ok: true });
});

// With Firebase's own confirmation page (no custom action URL) Hackcrew hears nothing, so the account asks
// Firebase now and then while it is unconfirmed
const FIREBASE_CHECK_MS = 30_000;
const firebaseChecked = new Map<string, number>();

async function catchUpFirebaseVerification(user: UserDoc) {
  if (user.emailVerified || user.isDemo || !useFirebaseEmails()) return user;
  const id = user._id.toHexString();
  if (Date.now() - (firebaseChecked.get(id) ?? 0) < FIREBASE_CHECK_MS) return user;
  firebaseChecked.set(id, Date.now());
  try {
    if (!(await firebaseSaysVerified(id))) return user;
    const { users } = await collections();
    await users.updateOne({ _id: user._id }, { $set: { emailVerified: true } });
    return { ...user, emailVerified: true };
  } catch {
    return user;
  }
}

authRouter.get('/me', requireUser('Not signed in'), async (req, res) => {
  const { users } = await collections();
  const found = await users.findOne({ _id: currentUserId(res) });
  if (!found) {
    // The account was deleted after the session was issued
    deleteSession(res);
    res.status(401).json({ error: 'Not signed in' });
    return;
  }
  const user = await catchUpFirebaseVerification(found);
  // The page says which time zone it runs in; kept for activity days and reminder times
  const zone = req.get('x-time-zone');
  if (zone && zone.length <= 64 && zone !== user.timeZone && safeTimeZone(zone) === zone) {
    await users.updateOne({ _id: user._id }, { $set: { timeZone: zone } });
  }
  res.json({ user: toPublicUser(user) });
});

// --- Profile --------------------------------------------------------------

const profileSchema = z
  .object({
    name: z.string().trim().min(1, 'Enter your name').max(100).optional(),
    username: usernameSchema.optional(),
  })
  .refine((v) => v.name !== undefined || v.username !== undefined, 'Send a name or a username');

const passwordChangeSchema = z.object({
  currentPassword: z.string().min(1, 'Enter your current password').max(200),
  newPassword: z.string().min(8, 'Use at least 8 characters for your new password').max(200),
});

const deleteAccountSchema = z.object({
  // Typed by the user to confirm, checked against the account's email
  confirmEmail: z.string().trim().toLowerCase(),
  password: z.string().max(200).optional(),
});

// Update the display name and/or username
authRouter.patch('/me', requireUser('Not signed in'), async (req, res) => {
  const parsed = profileSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0].message });
    return;
  }
  const { name, username } = parsed.data;
  if (username && (await isUsernameTaken(username, currentUserId(res)))) {
    res.status(409).json({ error: `The username ${username} is taken. Try another.` });
    return;
  }
  const { users } = await collections();
  let user: UserDoc | null;
  try {
    user = await users.findOneAndUpdate(
      { _id: currentUserId(res) },
      { $set: { ...(name !== undefined ? { name } : {}), ...(username ? { handle: username } : {}) } },
      { returnDocument: 'after' }
    );
  } catch (err) {
    if (!isDuplicateUsername(err)) throw err;
    res.status(409).json({ error: `The username ${username} is taken. Try another.` });
    return;
  }
  if (!user) {
    res.status(401).json({ error: 'Not signed in' });
    return;
  }
  res.json({ user: toPublicUser(user) });
});

// Change the password; every other device is signed out, this one stays signed in
authRouter.post('/password', requireUser('Not signed in'), async (req, res) => {
  const parsed = passwordChangeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0].message });
    return;
  }

  const { users } = await collections();
  const user = await users.findOne({ _id: currentUserId(res) });
  if (!user) {
    res.status(401).json({ error: 'Not signed in' });
    return;
  }
  if (!user.passwordHash) {
    res.status(400).json({ error: `This account signs in with ${signInProviders(user)}, so it has no password to change.` });
    return;
  }
  const userKey = user._id.toHexString();
  const attempts = await check(PASSWORD_CHANGE_FAILS, userKey);
  if (!attempts.allowed) {
    tooMany(res, attempts.retryAfter, 'Too many wrong passwords');
    return;
  }
  if (!(await bcrypt.compare(parsed.data.currentPassword, user.passwordHash))) {
    await hit(PASSWORD_CHANGE_FAILS, userKey);
    res.status(400).json({ error: 'Your current password is incorrect.' });
    return;
  }

  const updated = await users.findOneAndUpdate(
    { _id: user._id },
    { $set: { passwordHash: await bcrypt.hash(parsed.data.newPassword, 12) }, $inc: { sessionVersion: 1 } },
    { returnDocument: 'after' }
  );
  await createSession(res, updated!);
  res.json({ user: toPublicUser(updated!) });
});

// Sign out every device, including this one
authRouter.post('/logout-all', requireUser('Not signed in'), async (_req, res) => {
  const { users, pushDevices } = await collections();
  await users.updateOne({ _id: currentUserId(res) }, { $inc: { sessionVersion: 1 } });
  // A lost or shared device should stop showing this account's notifications too
  await pushDevices.deleteMany({ userId: currentUserId(res) });
  deleteSession(res);
  res.json({ ok: true });
});

// Permanently delete the account and all of its hackathons
authRouter.delete('/me', requireUser('Not signed in'), async (req, res) => {
  const parsed = deleteAccountSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Type your email address to confirm.' });
    return;
  }

  const { users, hackathons } = await collections();
  const user = await users.findOne({ _id: currentUserId(res) });
  if (!user) {
    res.status(401).json({ error: 'Not signed in' });
    return;
  }
  // Demo accounts have a random placeholder email, so they confirm with the word "delete" instead
  const expected = user.isDemo ? 'delete' : user.email;
  if (parsed.data.confirmEmail !== expected) {
    res.status(400).json({
      error: user.isDemo ? 'Type "delete" to confirm.' : 'The email you typed does not match this account.',
    });
    return;
  }
  if (user.passwordHash && !(await bcrypt.compare(parsed.data.password ?? '', user.passwordHash))) {
    res.status(400).json({ error: 'Your password is incorrect.' });
    return;
  }

  const { friendships, invites, projects } = await collections();
  const hex = user._id.toHexString();
  await hackathons.deleteMany({ ownerId: user._id });
  // Leave other teams cleanly: off their member lists, and no longer shown as invited
  await hackathons.updateMany(
    { $or: [{ memberIds: user._id }, { 'operatives.invitedUserId': hex }] },
    { $pull: { memberIds: user._id, operatives: { invitedUserId: hex } }, $inc: { version: 1 } }
  );
  await projects.deleteMany({ ownerId: user._id });
  await forgetGitHubConnection(user._id);
  // Off other projects, with their cards left unassigned
  await projects.updateMany(
    { memberIds: user._id },
    {
      $pull: { memberIds: user._id, members: { userId: user._id } },
      $set: { 'tasks.$[t].assigneeId': null, 'tasks.$[t].assignedBy': null, 'tasks.$[t].assignedAt': null },
    },
    { arrayFilters: [{ 't.assigneeId': hex }] }
  );
  await projects.updateMany({ 'pendingInvites.userId': user._id }, { $pull: { pendingInvites: { userId: user._id } } });
  await friendships.deleteMany({ $or: [{ requesterId: user._id }, { addresseeId: user._id }] });
  await invites.deleteMany({ $or: [{ inviteeUserId: user._id }, { invitedBy: user._id }] });
  await (await collections()).pushDevices.deleteMany({ userId: user._id });
  // Its Firebase user (made for verification emails) goes too, so the address can sign up again later
  if (firebaseEmailsReady()) {
    await deleteFirebaseUser(user._id.toHexString()).catch((err) =>
      console.error('Could not delete the Firebase user:', err instanceof Error ? err.message : err)
    );
  }
  await users.deleteOne({ _id: user._id });
  deleteSession(res);
  res.json({ ok: true });
});

// Finishes a Google or GitHub sign-in started in the Android app: the one-time code from the browser plus the secret the
// app kept. Starts the app's session
const appLoginSchema = z.object({ token: z.string().min(20).max(200), verifier: z.string().min(43).max(128) });
authRouter.post('/app-login', limitByIp(LINK_TRIES_IP), async (req, res) => {
  const parsed = appLoginSchema.safeParse(req.body);
  const userId = parsed.success ? await consumeAppLogin(parsed.data.token, parsed.data.verifier) : null;
  const { users } = await collections();
  const user = userId && (await users.findOne({ _id: userId }));
  if (!user) {
    res.status(400).json({ error: 'That sign-in link has expired or was already used. Try signing in again.' });
    return;
  }
  await createSession(res, user);
  res.json({ user: toPublicUser(user) });
});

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
      const code = await issueToken(result.user._id, 'app_login', APP_LOGIN_TTL_MS, appChallenge);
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
  authRouter.get(`/${provider}`, startOAuth(provider));
  authRouter.get(`/${provider}/callback`, finishOAuth(provider));
  authRouter.delete(`/${provider}`, requireUser('Not signed in'), disconnectOAuth(provider));
}
