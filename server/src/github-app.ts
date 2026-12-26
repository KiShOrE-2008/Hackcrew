/*
 * The Hackcrew GitHub App: people choose repositories to share, and Hackcrew reads them, private ones included.
 *
 * No GitHub token is stored. When someone connects, their own token is used once to learn which installations and
 * repositories are theirs, then dropped. Later reads use one-hour tokens the app makes for itself, limited to the
 * single repository being read.
 */
import { createHmac, createPrivateKey, timingSafeEqual } from 'node:crypto';
import { SignJWT } from 'jose';
import type { ObjectId } from 'mongodb';
import { collections } from './db.js';
import { env } from './env.js';
import { githubCall, GitHubError } from './github.js';
import type { GitHubRepoChoice } from '../../client/src/lib/types.js';

export interface GitHubInstallation {
  id: number;
  // The person or organisation whose repositories these are
  account: string;
  isOrganization: boolean;
  // null: the person's own account, so everything they shared is theirs to use. Otherwise the ids of the shared
  // repositories they could open themselves when they connected; an organisation may share more than that
  repoIds: number[] | null;
}

/** Stored on the user: which repositories they may bring into Hackcrew. Holds no secrets */
export interface GitHubConnection {
  githubId: number;
  login: string;
  installations: GitHubInstallation[];
  connectedAt: Date;
}

interface RawAccount {
  id: number;
  login: string;
  type?: string;
}
interface RawRepository {
  id: number;
  name: string;
  full_name: string;
  html_url: string;
  description: string | null;
  homepage: string | null;
  private: boolean;
  language: string | null;
  pushed_at: string | null;
}

const PAGE = 100;
const MAX_REPO_PAGES = 10;
const GONE = 'Hackcrew can no longer read this repository. Pick it again from Edit to reconnect it.';

export const githubAppReady = () =>
  Boolean(env.githubAppSlug && env.githubAppClientId && env.githubAppClientSecret && env.githubAppPrivateKey);

// --- The app's own tokens -------------------------------------------------------------------------------------

async function appJwt() {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT()
    .setProtectedHeader({ alg: 'RS256' })
    .setIssuer(env.githubAppClientId!)
    // A minute back, in case this server's clock is ahead of GitHub's
    .setIssuedAt(now - 60)
    .setExpirationTime(now + 9 * 60)
    .sign(createPrivateKey(env.githubAppPrivateKey!));
}

const tokens = new Map<string, { value: string; expiresAt: number }>();

/** A token for an installation, or for just one of its repositories; reused until shortly before it expires */
async function installationToken(installationId: number, repoId?: number) {
  const key = `${installationId}:${repoId ?? 'all'}`;
  const cached = tokens.get(key);
  if (cached && cached.expiresAt > Date.now() + 2 * 60_000) return cached.value;
  const made = await githubCall<{ token: string; expires_at: string }>(`/app/installations/${installationId}/access_tokens`, {
    token: await appJwt(),
    method: 'POST',
    body: repoId ? { repository_ids: [repoId] } : {},
  });
  if (tokens.size > 500) tokens.clear();
  tokens.set(key, { value: made.token, expiresAt: Date.parse(made.expires_at) });
  return made.token;
}

// --- Connecting -----------------------------------------------------------------------------------------------

/** Every page of a GitHub list, up to the limit */
async function allPages<T>(path: string, token: string, pick: (body: Record<string, unknown>) => T[]) {
  const found: T[] = [];
  for (let page = 1; page <= MAX_REPO_PAGES; page++) {
    const items = pick(await githubCall<Record<string, unknown>>(`${path}?per_page=${PAGE}&page=${page}`, { token }));
    found.push(...items);
    if (items.length < PAGE) break;
  }
  return found;
}

/**
 * Turns the code GitHub sent back into the person's connection. What they may use comes only from GitHub's answers
 * to their own token, never from the installation_id in the address, which anyone could make up
 */
export async function connectionFromCode(code: string): Promise<GitHubConnection> {
  const res = await fetch(`${env.githubOauthUrl}/login/oauth/access_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({ code, client_id: env.githubAppClientId!, client_secret: env.githubAppClientSecret! }),
    signal: AbortSignal.timeout(8000),
  });
  const { access_token: token } = (await res.json().catch(() => ({}))) as { access_token?: string };
  if (!res.ok || !token) throw new GitHubError('GitHub did not accept the connection.');

  const [me, installations] = await Promise.all([
    githubCall<RawAccount>('/user', { token }),
    allPages(
      '/user/installations',
      token,
      (body) => body.installations as { id: number; account: RawAccount; suspended_at?: string | null }[]
    ),
  ]);
  return {
    githubId: me.id,
    login: me.login,
    connectedAt: new Date(),
    installations: await Promise.all(
      installations
        .filter((i) => !i.suspended_at)
        .map(async (i): Promise<GitHubInstallation> => ({
          id: i.id,
          account: i.account.login,
          isOrganization: i.account.type === 'Organization',
          repoIds:
            i.account.id === me.id
              ? null
              : (await allPages(`/user/installations/${i.id}/repositories`, token, (body) => body.repositories as RawRepository[])).map(
                  (r) => r.id
                ),
        }))
    ),
  };
}

/** Forgets a person's connection, and what was read through it for the projects they connected */
export async function forgetGitHubConnection(userId: ObjectId) {
  const { users, projects } = await collections();
  await users.updateOne({ _id: userId }, { $unset: { githubRepos: '' } });
  await projects.updateMany({ repoLinkedBy: userId, 'github.private': true }, { $set: clearedSnapshot(GONE) });
  // Only where something was read: setting this on the others would leave half a snapshot
  await projects.updateMany({ repoLinkedBy: userId, github: { $exists: true } }, { $set: { 'github.live': false } });
  await projects.updateMany({ repoLinkedBy: userId }, { $unset: { repoLinkedBy: '' } });
}

/** Removes what was read from a repository; it stays marked private so its link is not shown publicly */
const clearedSnapshot = (error: string) => ({
  'github.error': error,
  'github.info': null,
  'github.commits': [],
  'github.pulls': [],
});

// --- Reading --------------------------------------------------------------------------------------------------

const toChoice = (r: RawRepository): GitHubRepoChoice => ({
  id: r.id,
  name: r.name,
  fullName: r.full_name,
  url: r.html_url,
  description: r.description ?? '',
  homepage: /^https?:\/\//i.test(r.homepage ?? '') ? r.homepage! : '',
  private: r.private,
  language: r.language,
  pushedAt: r.pushed_at,
});

const mayUse = (installation: GitHubInstallation, repoId: number) =>
  installation.repoIds === null || installation.repoIds.includes(repoId);

/** The repositories the person can bring into a project, most recently pushed first */
export async function listRepositories(connection: GitHubConnection) {
  const lists = await Promise.all(
    connection.installations.map(async (installation) => {
      try {
        const token = await installationToken(installation.id);
        const repos = await allPages('/installation/repositories', token, (body) => body.repositories as RawRepository[]);
        return repos.filter((r) => mayUse(installation, r.id)).map(toChoice);
      } catch (err) {
        // The app was removed from that account: the others still count
        if (err instanceof GitHubError && err.gone) return [];
        throw err;
      }
    })
  );
  return lists.flat().sort((a, b) => (b.pushedAt ?? '').localeCompare(a.pushedAt ?? ''));
}

/** Languages making up at least 5% of the repository, largest first */
export async function repositoryLanguages(connection: GitHubConnection, repoId: number, fullName: string) {
  const access = await repositoryAccess(connection, fullName);
  if (!access || access.repoId !== repoId) return [];
  const bytes = await githubCall<Record<string, number>>(`/repos/${fullName}/languages`, { token: access.token });
  const total = Object.values(bytes).reduce((a, b) => a + b, 0);
  return Object.entries(bytes)
    .filter(([, n]) => n / total >= 0.05)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([name]) => name);
}

/**
 * A token for reading one repository on the person's behalf, or null when they have not shared it.
 * In somebody else's account their access is checked again each time, so losing it there ends it here
 */
export async function repositoryAccess(connection: GitHubConnection, fullName: string) {
  const owner = fullName.split('/')[0].toLowerCase();
  const installation = connection.installations.find((i) => i.account.toLowerCase() === owner);
  if (!installation) return null;
  try {
    const found = await githubCall<RawRepository>(`/repos/${fullName}`, { token: await installationToken(installation.id) });
    if (!mayUse(installation, found.id)) return null;
    const token = await installationToken(installation.id, found.id);
    if (installation.repoIds !== null && found.private) {
      const access = await githubCall<{ permission: string; user: RawAccount | null }>(
        `/repos/${fullName}/collaborators/${encodeURIComponent(connection.login)}/permission`,
        { token }
      );
      if (access.permission === 'none' || access.user?.id !== connection.githubId) return null;
    }
    return { token, repoId: found.id, installationId: installation.id };
  } catch (err) {
    if (err instanceof GitHubError && err.gone) return null;
    throw err;
  }
}

// --- Messages from GitHub -------------------------------------------------------------------------------------

export function isFromGitHub(body: Buffer, signature: string | undefined) {
  if (!env.githubAppWebhookSecret || !signature) return false;
  const expected = Buffer.from(`sha256=${createHmac('sha256', env.githubAppWebhookSecret).update(body).digest('hex')}`);
  const given = Buffer.from(signature);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** The app was removed from (or paused on) an account, or some repositories were taken back */
export async function accessRemoved(installationId: number, repoIds?: number[]) {
  const { users, projects } = await collections();
  for (const key of tokens.keys()) if (key.startsWith(`${installationId}:`)) tokens.delete(key);
  await projects.updateMany(
    { 'github.installationId': installationId, ...(repoIds ? { 'github.repoId': { $in: repoIds } } : {}) },
    [
      {
        $set: {
          'github.live': false,
          // Public repositories can still be read by anyone, so what was read from them stays
          'github.error': { $cond: ['$github.private', GONE, '$github.error'] },
          'github.info': { $cond: ['$github.private', null, '$github.info'] },
          'github.commits': { $cond: ['$github.private', [], '$github.commits'] },
          'github.pulls': { $cond: ['$github.private', [], '$github.pulls'] },
        },
      },
    ]
  );
  if (!repoIds) {
    await users.updateMany(
      { 'githubRepos.installations.id': installationId },
      { $pull: { 'githubRepos.installations': { id: installationId } } }
    );
  }
}

/** Someone withdrew their permission on GitHub */
export async function authorizationRevoked(githubId: number) {
  const { users } = await collections();
  const found = await users.find({ 'githubRepos.githubId': githubId }, { projection: { _id: 1 } }).toArray();
  for (const user of found) await forgetGitHubConnection(user._id);
}
