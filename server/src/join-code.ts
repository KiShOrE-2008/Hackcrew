/*
 * Codes for joining a hackathon's team: eight letters and digits shown as ABCD-EFGH, typed in or scanned as a QR
 * code of /invite/ABCD-EFGH. Unlike an emailed invite, one code lets the whole team in until it expires, the lead
 * turns it off, or the lead removes someone.
 */
import { randomInt } from 'node:crypto';
import { ObjectId } from 'mongodb';
import { collections } from './db.js';
import { check, hit, type Limit } from './rate-limit.js';

// No letters or digits that look alike (0 O, 1 I L)
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const JOIN_CODE_DAYS = 7;
export const MAX_TEAM = 50;
// Wrong codes from one network, against guessing; right ones are not counted, so a whole venue can join
const WRONG_CODES: Limit = { name: 'join-code', max: 40, windowMs: 15 * 60 * 1000 };

export const newJoinCode = () => Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

export const showCode = (code: string) => `${code.slice(0, 4)}-${code.slice(4)}`;

/** The stored form of a typed code ("abcd efgh", "ABCD-EFGH"), or null if it cannot be one */
export function readJoinCode(typed: string) {
  const code = typed.toUpperCase().replace(/[\s-]/g, '');
  return code.length === 8 && [...code].every((c) => ALPHABET.includes(c)) ? code : null;
}

export class TooManyCodes extends Error {
  constructor(public retryAfter: number) {
    super('Too many wrong codes');
  }
}

/** The hackathon a code opens, or null */
export async function findByJoinCode(code: string, ip: string) {
  const limit = await check(WRONG_CODES, ip);
  if (!limit.allowed) throw new TooManyCodes(limit.retryAfter);
  const { hackathons, users } = await collections();
  const hackathon = await hackathons.findOne({ 'joinLink.code': code, 'joinLink.expiresAt': { $gt: new Date() } });
  if (!hackathon) {
    await hit(WRONG_CODES, ip);
    return null;
  }
  const lead = await users.findOne({ _id: hackathon.ownerId }, { projection: { name: 1 } });
  return { hackathon, inviterName: lead?.name ?? 'A teammate' };
}

export const newOperativeId = () => `op-${new ObjectId().toHexString()}`;
