import { createHash, randomBytes } from 'node:crypto';
import { ObjectId } from 'mongodb';
import { collections } from './db.js';

// telegram_link: connects a Telegram chat to an account (telegram-bot.ts)
// app_login: the one-time code that hands a Google or GitHub sign-in from the phone's browser back to the Android app
// discord_link and discord_channel: the codes for the Discord bot's /link and /connect commands (discord-bot.ts)
// change_email: confirms a new address before the account moves to it
export type TokenPurpose = 'change_email' | 'verify_email' | 'reset_password' | 'app_login' | 'telegram_link' | 'discord_link' | 'discord_channel';

export interface TokenDoc {
  _id: ObjectId;
  userId: ObjectId;
  purpose: TokenPurpose;
  // Only a hash is stored, so a database leak does not reveal usable links
  tokenHash: string;
  // app_login only: hash of the secret the app keeps, so an intercepted code is useless on its own (PKCE)
  challenge?: string;
  // change_email only: the address the account moves to
  newEmail?: string;
  // discord_channel only: the hackathon or project whose updates the channel will get
  hackathonId?: ObjectId;
  projectId?: ObjectId;
  expiresAt: Date;
  createdAt: Date;
}

export function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

export function newRawToken() {
  return randomBytes(32).toString('base64url');
}

/** Creates a single-use token, replacing any earlier one for the same purpose */
export async function issueToken(userId: ObjectId, purpose: TokenPurpose, ttlMs: number, extra: Pick<TokenDoc, 'challenge' | 'newEmail' | 'hackathonId' | 'projectId'> = {}) {
  const { tokens } = await collections();
  const raw = newRawToken();
  await tokens.deleteMany({ userId, purpose });
  await tokens.insertOne({
    _id: new ObjectId(),
    userId,
    purpose,
    tokenHash: hashToken(raw),
    ...(extra.challenge ? { challenge: extra.challenge } : {}),
    ...(extra.newEmail ? { newEmail: extra.newEmail } : {}),
    ...(extra.hackathonId ? { hackathonId: extra.hackathonId } : {}),
    ...(extra.projectId ? { projectId: extra.projectId } : {}),
    expiresAt: new Date(Date.now() + ttlMs),
    createdAt: new Date(),
  });
  return raw;
}

/** The PKCE challenge for a secret: base64url of its SHA-256 */
export const pkceChallenge = (verifier: string) => createHash('sha256').update(verifier).digest('base64url');

/** Uses up an app sign-in code, but only together with the secret the app started with */
export async function consumeAppLogin(raw: string, verifier: string) {
  const { tokens } = await collections();
  const doc = await tokens.findOneAndDelete({
    tokenHash: hashToken(raw),
    purpose: 'app_login',
    challenge: pkceChallenge(verifier),
    expiresAt: { $gt: new Date() },
  });
  return doc?.userId ?? null;
}

/** Uses up a token; null if it is unknown, used or expired */
export async function takeToken(raw: string, purpose: TokenPurpose) {
  const { tokens } = await collections();
  return tokens.findOneAndDelete({ tokenHash: hashToken(raw), purpose, expiresAt: { $gt: new Date() } });
}

/** takeToken() for tokens that only name a person; returns their id */
export async function consumeToken(raw: string, purpose: TokenPurpose) {
  return (await takeToken(raw, purpose))?.userId ?? null;
}
