import { ObjectId } from 'mongodb';
import { collections } from './db.js';

/** One sign-in, so it can be listed and ended on its own. The cookie names it with "sid" */
export interface SessionDoc {
  _id: ObjectId;
  userId: ObjectId;
  // The user's sessionVersion when it started; older ones are already signed out
  version: number;
  device: string;
  createdAt: Date;
  lastSeenAt: Date;
  expiresAt: Date;
}

/** "Firefox on Linux", from the browser's own description of itself */
export function deviceName(userAgent = '') {
  const browser = /Edg\//.test(userAgent)
    ? 'Edge'
    : /Firefox|FxiOS/.test(userAgent)
      ? 'Firefox'
      : /Chrome|CriOS/.test(userAgent)
        ? 'Chrome'
        : /Safari/.test(userAgent)
          ? 'Safari'
          : 'Browser';
  const system = /Android/.test(userAgent)
    ? 'Android'
    : /iPhone|iPad/.test(userAgent)
      ? 'iOS'
      : /Windows/.test(userAgent)
        ? 'Windows'
        : /Mac OS/.test(userAgent)
          ? 'macOS'
          : /Linux/.test(userAgent)
            ? 'Linux'
            : 'an unknown device';
  return `${browser} on ${system}`;
}

const SEEN_EVERY_MS = 10 * 60 * 1000;

/** Whether this sign-in still stands; also notes that it was used */
export async function touchSession(sid: string, userId: ObjectId) {
  if (!ObjectId.isValid(sid)) return false;
  const { sessions } = await collections();
  const session = await sessions.findOne({ _id: new ObjectId(sid), userId });
  if (!session) return false;
  if (Date.now() - session.lastSeenAt.getTime() > SEEN_EVERY_MS) {
    await sessions.updateOne({ _id: session._id }, { $set: { lastSeenAt: new Date() } });
  }
  return true;
}

export async function endSession(sid: string | undefined) {
  if (!sid || !ObjectId.isValid(sid)) return;
  const { sessions } = await collections();
  await sessions.deleteOne({ _id: new ObjectId(sid) });
}
