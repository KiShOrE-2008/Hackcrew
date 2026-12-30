/*
 * Accounts: signing up and in, demo accounts, the signed-in user, profile, password and deleting the account.
 * Email links, and Google and GitHub sign-in, have their own files (auth-email.ts, auth-oauth.ts), mounted at the end.
 */
import { Router } from 'express';
import { ObjectId } from 'mongodb';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { collections } from '../db.js';
import { env } from '../env.js';
import { createSession, deleteSession, readSession, signedInWithin } from '../session.js';
import { endSession } from '../sessions.js';
import { currentUserId, requireUser } from '../auth-middleware.js';
import { toHackathonDocs, toPublicUser, type UserDoc } from '../models.js';
import { safeTimeZone } from '../heatmap-svg.js';
import { buildSampleHackathons, buildSampleProject } from '../sample-data.js';
import { forgetGitHubConnection } from '../github-app.js';
import { consumeAppLogin, issueToken } from '../tokens.js';
import { newPasswordSchema } from '../passwords.js';
import { sendMail } from '../mailer.js';
import { emailChangedNotice, emailChangeEmail } from '../emails.js';
import { insertUserWithUsername, isDuplicateUsername, isUsernameTaken, usernameSchema } from '../usernames.js';
import {
  check,
  clear,
  clientIp,
  hit,
  limitByIp,
  tooMany,
} from '../rate-limit.js';
import { deleteFirebaseUser, firebaseEmailsReady, firebaseSaysVerified, useFirebaseEmails } from '../firebase.js';
import { LOGIN_FAILS_ACCOUNT_IP, LOGIN_FAILS_ACCOUNT, LOGIN_FAILS_IP, PASSWORD_CHANGE_FAILS, SIGNUPS_IP, LINK_TRIES_IP, DEMOS_IP, EMAILS_ADDRESS } from './auth-limits.js';
import { deleteDataOf, deleteTracesOf } from '../cleanup.js';
import { emailLinksRouter, sendVerification } from './auth-email.js';
import { oauthRouter } from './auth-oauth.js';

export const authRouter = Router();

/** How an account without a password signs in, for messages: "Google", "GitHub" or "Google or GitHub" */
function signInProviders(user: UserDoc) {
  const names = [user.googleId && 'Google', user.githubId && 'GitHub'].filter(Boolean);
  return names.length ? names.join(' or ') : 'Google or GitHub';
}

const signupSchema = z.object({
  name: z.string().trim().min(1, 'Enter your name').max(100),
  email: z.email('Enter a valid email address').trim().toLowerCase(),
  password: newPasswordSchema('Use at least 8 characters for your password'),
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

authRouter.post('/logout', async (req, res) => {
  // Ended on the server too, so a copy of the cookie stops working
  await endSession((await readSession(req))?.sid);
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
  // Left out by an account that has no password yet
  currentPassword: z.string().max(200).optional(),
  newPassword: newPasswordSchema('Use at least 8 characters for your new password'),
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

// Setting a first password asks for no other proof than a sign-in this recent
const FIRST_PASSWORD_WINDOW_MS = 15 * 60 * 1000;

// Change the password, or set the first one; every other device is signed out, this one stays signed in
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
  if (user.passwordHash) {
    const userKey = user._id.toHexString();
    const attempts = await check(PASSWORD_CHANGE_FAILS, userKey);
    if (!attempts.allowed) {
      tooMany(res, attempts.retryAfter, 'Too many wrong passwords');
      return;
    }
    const current = parsed.data.currentPassword;
    if (!current || !(await bcrypt.compare(current, user.passwordHash))) {
      await hit(PASSWORD_CHANGE_FAILS, userKey);
      res.status(400).json({ error: current ? 'Your current password is incorrect.' : 'Enter your current password.' });
      return;
    }
  } else {
    // A password signs in by email, so the address must be proven first
    if (user.isDemo || !user.emailVerified) {
      res.status(403).json({ error: 'Confirm your email address before setting a password.' });
      return;
    }
    if (!(await signedInWithin(req, FIRST_PASSWORD_WINDOW_MS))) {
      res.status(403).json({ error: `For your safety, sign out, sign in with ${signInProviders(user)} again, and set the password within 15 minutes.` });
      return;
    }
  }

  const updated = await users.findOneAndUpdate(
    { _id: user._id },
    { $set: { passwordHash: await bcrypt.hash(parsed.data.newPassword, 12) }, $inc: { sessionVersion: 1 } },
    { returnDocument: 'after' }
  );
  await createSession(res, updated!);
  res.json({ user: toPublicUser(updated!) });
});

const emailChangeSchema = z.object({
  newEmail: z.email('Enter a valid email address').trim().toLowerCase(),
  password: z.string().max(200).optional(),
});

// Ask to move the account to another address. Nothing changes until the link sent there is confirmed
authRouter.post('/email', requireUser('Not signed in'), async (req, res) => {
  const parsed = emailChangeSchema.safeParse(req.body);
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
  if (user.isDemo || !env.canSendMail) {
    res.status(403).json({ error: 'Changing the email address is not available here.' });
    return;
  }
  const userKey = user._id.toHexString();
  if (user.passwordHash) {
    const attempts = await check(PASSWORD_CHANGE_FAILS, userKey);
    if (!attempts.allowed) {
      tooMany(res, attempts.retryAfter, 'Too many wrong passwords');
      return;
    }
    if (!(await bcrypt.compare(parsed.data.password ?? '', user.passwordHash))) {
      await hit(PASSWORD_CHANGE_FAILS, userKey);
      res.status(400).json({ error: 'Your password is incorrect.' });
      return;
    }
  } else if (!(await signedInWithin(req, FIRST_PASSWORD_WINDOW_MS))) {
    res.status(403).json({ error: `For your safety, sign out, sign in with ${signInProviders(user)} again, and retry within 15 minutes.` });
    return;
  }
  const { newEmail } = parsed.data;
  if (newEmail === user.email) {
    res.status(400).json({ error: 'That is already your email address.' });
    return;
  }
  if (await users.findOne({ email: newEmail }, { projection: { _id: 1 } })) {
    res.status(409).json({ error: 'Another account already uses that address.' });
    return;
  }
  if (!(await hit(EMAILS_ADDRESS, newEmail)).allowed) {
    res.status(429).json({ error: 'A link was sent recently. Check that inbox or try again in an hour.' });
    return;
  }
  const token = await issueToken(user._id, 'change_email', 60 * 60 * 1000, { newEmail });
  if (!(await sendMail(emailChangeEmail(newEmail, user.name, token)))) {
    res.status(502).json({ error: 'The email could not be sent. Try again later.' });
    return;
  }
  if (user.emailVerified) await sendMail(emailChangedNotice(user.email, user.name, newEmail));
  res.json({ ok: true });
});

// The devices signed in right now
authRouter.get('/sessions', requireUser('Not signed in'), async (req, res) => {
  const { users, sessions } = await collections();
  const userId = currentUserId(res);
  const user = await users.findOne({ _id: userId }, { projection: { sessionVersion: 1 } });
  const current = (await readSession(req))?.sid;
  const list = await sessions
    .find({ userId, version: user?.sessionVersion ?? 0, expiresAt: { $gt: new Date() } })
    .sort({ lastSeenAt: -1 })
    .limit(50)
    .toArray();
  res.json({
    sessions: list.map((s) => ({
      id: s._id.toHexString(),
      device: s.device,
      createdAt: s.createdAt.toISOString(),
      lastSeenAt: s.lastSeenAt.toISOString(),
      current: s._id.toHexString() === current,
    })),
  });
});

authRouter.delete('/sessions/:id', requireUser('Not signed in'), async (req, res) => {
  const id = String(req.params.id);
  const { sessions } = await collections();
  if (ObjectId.isValid(id)) await sessions.deleteOne({ _id: new ObjectId(id), userId: currentUserId(res) });
  res.json({ ok: true });
});

// Sign out every device, including this one
authRouter.post('/logout-all', requireUser('Not signed in'), async (_req, res) => {
  const { users, pushDevices } = await collections();
  await users.updateOne({ _id: currentUserId(res) }, { $inc: { sessionVersion: 1 }, $unset: { discord: '' } });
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
  const owned = { ownerId: user._id };
  const ownedIds = [
    ...(await hackathons.find(owned, { projection: { _id: 1 } }).toArray()),
    ...(await projects.find(owned, { projection: { _id: 1 } }).toArray()),
  ].map((d) => d._id);
  await deleteDataOf(ownedIds);
  await deleteTracesOf(user._id);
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

authRouter.use(emailLinksRouter);
authRouter.use(oauthRouter);
