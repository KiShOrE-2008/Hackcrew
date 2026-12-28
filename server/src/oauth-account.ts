import { ObjectId } from 'mongodb';
import { collections } from './db.js';
import { dropOutsideAccess } from './reclaim.js';
import type { UserDoc } from './models.js';
import { insertUserWithUsername, isDuplicateUsername, isUsernameTaken, usernameSchema } from './usernames.js';

/** The sign-in providers an account can be connected to, and the user field that holds each one's account id */
export type OAuthProvider = 'google' | 'github';
const ID_FIELD = { google: 'googleId', github: 'githubId' } as const satisfies Record<OAuthProvider, keyof UserDoc>;

export interface OAuthProfile {
  // The provider's own, permanent id for the account
  id: string;
  // An address the provider has verified belongs to this person
  email: string;
  name?: string;
  picture?: string;
  // GitHub only: the username, used for the profile link and as a first choice of Hackcrew username
  login?: string;
}

export type OAuthSignInResult = { user: UserDoc } | { error: `${OAuthProvider}_conflict` };
export type OAuthLinkResult =
  | { user: UserDoc }
  | { error: `${OAuthProvider}_in_use` | `${OAuthProvider}_already_connected` };

const githubLink = (profile: OAuthProfile) => (profile.login ? `https://github.com/${profile.login}` : null);

/**
 * Connects a provider's account to an account the user is already signed in to.
 * Being signed in proves they own the account, so unlike signInWithOAuthProfile the password is kept.
 * The account's email counts as verified only if the provider confirms that same address.
 */
export async function linkOAuthToUser(provider: OAuthProvider, userId: ObjectId, profile: OAuthProfile): Promise<OAuthLinkResult> {
  const field = ID_FIELD[provider];
  const { users } = await collections();

  const owner = await users.findOne({ [field]: profile.id });
  if (owner && !owner._id.equals(userId)) return { error: `${provider}_in_use` };

  const user = await users.findOne({ _id: userId });
  if (!user) return { error: `${provider}_in_use` };
  if (owner) return { user };
  if (user[field]) return { error: `${provider}_already_connected` };

  const link = githubLink(profile);
  const updated = await users.findOneAndUpdate(
    { _id: userId, [field]: { $exists: false } },
    {
      $set: {
        [field]: profile.id,
        ...(user.email === profile.email.toLowerCase() ? { emailVerified: true } : {}),
        // A picture already on the account (from the other provider) is kept
        ...(profile.picture && !user.avatarUrl ? { avatarUrl: profile.picture } : {}),
        ...(link && !user.links?.github ? { 'links.github': link } : {}),
      },
    },
    { returnDocument: 'after' }
  );
  return updated ? { user: updated } : { error: `${provider}_already_connected` };
}

/**
 * Finds the account for a provider sign-in, linking or creating one as needed.
 * The profile's email must already be verified by the provider.
 *
 * Password sign-up does not prove ownership of an email, so anyone could register someone else's
 * address before they arrive (and even connect their own Google or GitHub account to it). When a provider proves
 * the real owner, an unverified account with that email is handed over to them: its password and every other
 * provider link are removed and all of its existing sessions are signed out, so whoever created it loses access.
 */
export async function signInWithOAuthProfile(provider: OAuthProvider, profile: OAuthProfile): Promise<OAuthSignInResult> {
  const field = ID_FIELD[provider];
  const email = profile.email.toLowerCase();
  const { users } = await collections();
  const link = githubLink(profile);

  const linked = await users.findOne({ [field]: profile.id });
  if (linked) return { user: linked };

  const existing = await users.findOne({ email });
  if (existing) {
    // An unverified account has not proven it owns this email, so the provider account that does prove it
    // takes it over. A verified one keeps its link to a different account of the same provider.
    const claimFromUnverified = !existing.emailVerified;
    if (existing[field] && !claimFromUnverified) return { error: `${provider}_conflict` };

    const otherLinks = (Object.keys(ID_FIELD) as OAuthProvider[])
      .filter((p) => p !== provider)
      .map((p) => ID_FIELD[p]);
    const user = await users.findOneAndUpdate(
      // Matching the current id makes concurrent sign-ins safe
      { _id: existing._id, [field]: existing[field] ?? { $exists: false } },
      {
        $set: {
          [field]: profile.id,
          emailVerified: true,
          ...(profile.picture && (claimFromUnverified || !existing.avatarUrl) ? { avatarUrl: profile.picture } : {}),
          ...(link && !existing.links?.github ? { 'links.github': link } : {}),
          // A name chosen by whoever registered the unverified account is not trusted either
          ...(claimFromUnverified && profile.name ? { name: profile.name } : {}),
        },
        ...(claimFromUnverified
          ? {
              $unset: Object.fromEntries(['passwordHash', 'calendarTokenHash', 'discord', ...otherLinks].map((f) => [f, ''])),
              $inc: { sessionVersion: 1 },
            }
          : {}),
      },
      { returnDocument: 'after' }
    );
    if (user && claimFromUnverified) await dropOutsideAccess(user._id);
    return user ? { user } : { error: `${provider}_conflict` };
  }

  const newUser: UserDoc = {
    _id: new ObjectId(),
    email,
    name: profile.name || profile.login || email.split('@')[0],
    [field]: profile.id,
    emailVerified: true,
    avatarUrl: profile.picture,
    ...(link ? { links: { github: link } } : {}),
    createdAt: new Date(),
  };
  // A GitHub username makes a good Hackcrew username when it is free; otherwise one is made from the name
  const wanted = profile.login?.toLowerCase();
  if (wanted && usernameSchema.safeParse(wanted).success && !(await isUsernameTaken(wanted))) {
    try {
      return { user: await insertUserWithUsername(newUser, wanted) };
    } catch (err) {
      if (!isDuplicateUsername(err)) throw err;
    }
  }
  return { user: await insertUserWithUsername(newUser) };
}
