/** Email verification, password reset, and the links in Firebase's emails (mounted on authRouter, see auth.ts) */
import { Router } from 'express';
import { ObjectId } from 'mongodb';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { collections } from '../db.js';
import { createSession } from '../session.js';
import { currentUserId, requireUser } from '../auth-middleware.js';
import { toPublicUser, type UserDoc } from '../models.js';
import { sendMail } from '../mailer.js';
import { passwordResetEmail, verificationEmail } from '../emails.js';
import { consumeToken, issueToken, takeToken } from '../tokens.js';
import { newPasswordSchema } from '../passwords.js';
import { hit, limitByIp } from '../rate-limit.js';
import {
  applyFirebaseVerification,
  checkFirebaseReset,
  consumeFirebaseReset,
  FirebaseAuthError,
  sendFirebasePasswordReset,
  sendFirebaseVerification,
  useFirebaseEmails,
} from '../firebase.js';
import { RESET_REQUESTS_IP, EMAILS_ADDRESS, LINK_TRIES_IP } from './auth-limits.js';
import { dropOutsideAccess, OUTSIDE_ACCESS } from '../reclaim.js';

export const emailLinksRouter = Router();

// --- Email verification and password reset ---------------------------------

const VERIFY_TTL_MS = 2 * 24 * 60 * 60 * 1000;
const RESET_TTL_MS = 60 * 60 * 1000;
const allowEmailTo = async (address: string) => (await hit(EMAILS_ADDRESS, address)).allowed;

export async function sendVerification(user: UserDoc) {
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
  newPassword: newPasswordSchema('Use at least 8 characters for your new password'),
});
const forgotSchema = z.object({ email: z.email('Enter a valid email address').trim().toLowerCase() });

// Send the verification link again
emailLinksRouter.post('/resend-verification', requireUser('Not signed in'), async (_req, res) => {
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
emailLinksRouter.post('/verify-email', limitByIp(LINK_TRIES_IP), async (req, res) => {
  const parsed = tokenSchema.safeParse(req.body);
  const userId = parsed.success ? await consumeToken(parsed.data.token, 'verify_email') : null;
  // The same page confirms a move to a new address
  const change = parsed.success && !userId ? await takeToken(parsed.data.token, 'change_email') : null;
  if (change?.newEmail) {
    const { users, tokens } = await collections();
    try {
      await users.updateOne({ _id: change.userId }, { $set: { email: change.newEmail, emailVerified: true } });
    } catch (err) {
      if ((err as { code?: number }).code !== 11000) throw err;
      res.status(409).json({ error: 'Another account took that address in the meantime.' });
      return;
    }
    // Links sent to the old address stop working
    await tokens.deleteMany({ userId: change.userId, purpose: { $in: ['verify_email', 'reset_password'] } });
    res.json({ ok: true });
    return;
  }
  if (!userId) {
    res.status(400).json({ error: 'This link is invalid, already used or expired. Sign in and use "Send the link again" at the top of the page.' });
    return;
  }
  const { users } = await collections();
  await users.updateOne({ _id: userId }, { $set: { emailVerified: true } });
  res.json({ ok: true });
});

// Always answers the same way, so it cannot be used to find out which emails have accounts
emailLinksRouter.post('/forgot-password', limitByIp(RESET_REQUESTS_IP, 'Too many reset requests from this network'), async (req, res) => {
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
    newPassword: newPasswordSchema('Use at least 8 characters for your new password'),
  }),
]);

const FIREBASE_LINK_ERRORS: Record<string, string> = {
  EXPIRED_OOB_CODE: 'This link has expired. Ask for a new one.',
  INVALID_OOB_CODE: 'This link is invalid or was already used. Ask for a new one.',
  USER_DISABLED: 'This account is disabled.',
};

/** "a•••@gmail.com", so the reset page can say which account without showing the whole address */
const maskEmail = (email: string) => email.replace(/^(.)[^@]*(@.*)$/, (_m, first, domain) => `${first}•••${domain}`);

emailLinksRouter.post('/firebase-action', limitByIp(LINK_TRIES_IP), async (req, res) => {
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
    const user = await setNewPassword({ email }, parsed.data.newPassword);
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

/**
 * Sets the password after an emailed link proved the address, and signs out every session. If nobody had proved it
 * before, whoever made the account may not be its owner, so nothing they connected is kept
 */
async function setNewPassword(filter: { _id: ObjectId } | { email: string }, password: string) {
  const { users } = await collections();
  const before = await users.findOne(filter, { projection: { emailVerified: 1 } });
  if (!before) return null;
  const user = await users.findOneAndUpdate(
    { _id: before._id },
    {
      $set: { passwordHash: await bcrypt.hash(password, 12), emailVerified: true },
      $inc: { sessionVersion: 1 },
      ...(before.emailVerified ? {} : { $unset: OUTSIDE_ACCESS }),
    },
    { returnDocument: 'after' }
  );
  if (user && !before.emailVerified) await dropOutsideAccess(user._id);
  return user;
}

// Set a new password from the emailed link. This also proves the email, and signs out every other session
emailLinksRouter.post('/reset-password', limitByIp(LINK_TRIES_IP), async (req, res) => {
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
  const { tokens } = await collections();
  const user = await setNewPassword({ _id: userId }, parsed.data.newPassword);
  if (!user) {
    res.status(400).json({ error: 'This account no longer exists.' });
    return;
  }
  await tokens.deleteMany({ userId, purpose: 'verify_email' });
  await createSession(res, user);
  res.json({ user: toPublicUser(user) });
});
