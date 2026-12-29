/*
 * Signing up does not prove an email address, so someone can register yours before you do and set the account up to
 * keep a way in. When the real owner proves the address (a password reset, or Google or GitHub), everything that was
 * connected before that goes: other sign-ins, devices that get its notifications, calendar links, Discord,
 * shared repositories and codes for joining its teams
 */
import type { ObjectId } from 'mongodb';
import { collections } from './db.js';
import { forgetGitHubConnection } from './github-app.js';

/** Fields that let someone in, or read the account from outside, without its password */
export const OUTSIDE_ACCESS = { googleId: '', githubId: '', calendarTokenHash: '', discord: '' } as const;

/** The parts kept outside the account's own document. Call it with the update that unsets OUTSIDE_ACCESS */
export async function dropOutsideAccess(userId: ObjectId) {
  const { pushDevices, tokens, hackathons, projects } = await collections();
  await Promise.all([
    pushDevices.deleteMany({ userId }),
    // One-time links still waiting, such as one that would connect a Telegram chat
    tokens.deleteMany({ userId }),
    hackathons.updateMany({ ownerId: userId }, { $unset: { joinLink: '', discord: '' } }),
    projects.updateMany({ ownerId: userId }, { $unset: { discord: '' } }),
    forgetGitHubConnection(userId),
  ]);
}
