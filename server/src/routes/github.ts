import express, { Router, type Request, type Response } from 'express';
import { randomBytes } from 'node:crypto';
import { currentUserId, requireUser, sessionUserId } from '../auth-middleware.js';
import { collections } from '../db.js';
import { env } from '../env.js';
import {
  accessRemoved,
  authorizationRevoked,
  connectionFromCode,
  forgetGitHubConnection,
  githubAppReady,
  isFromGitHub,
  listRepositories,
  repositoryLanguages,
} from '../github-app.js';
import { GitHubError, toPull, type RawPull } from '../github.js';
import { syncRepository } from './projects.js';
import type { GitHubAccess } from '../../../client/src/lib/types.js';

// --- Messages from GitHub -------------------------------------------------------------------------------------

/**
 * Pushes, pull requests and access changes arrive here. Mounted before the JSON parser, because the signature covers
 * the exact bytes sent, and before the API rate limit, because everything comes from a few GitHub addresses
 */
export const githubWebhookRouter = Router();

interface WebhookBody {
  action?: string;
  ref?: string;
  repository?: { id: number; default_branch: string };
  pull_request?: RawPull;
  installation?: { id: number };
  repositories_removed?: { id: number }[];
  sender?: { id: number };
}

githubWebhookRouter.post('/', express.raw({ type: '*/*', limit: '25mb' }), async (req, res) => {
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  if (!isFromGitHub(raw, req.get('x-hub-signature-256'))) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  let body: WebhookBody;
  try {
    body = JSON.parse(raw.toString('utf8')) as WebhookBody;
  } catch {
    res.status(400).json({ error: 'Set the webhook content type to application/json.' });
    return;
  }

  const event = req.get('x-github-event');
  if (event === 'installation' && body.installation && (body.action === 'deleted' || body.action === 'suspend')) {
    await accessRemoved(body.installation.id);
  } else if (event === 'installation_repositories' && body.installation && body.repositories_removed?.length) {
    await accessRemoved(body.installation.id, body.repositories_removed.map((r) => r.id));
  } else if (event === 'github_app_authorization' && body.action === 'revoked' && body.sender) {
    await authorizationRevoked(body.sender.id);
  } else if (body.repository) {
    const pushed = event === 'push' && body.ref === `refs/heads/${body.repository.default_branch}`;
    if (pushed || (event === 'pull_request' && body.pull_request)) {
      const { projects } = await collections();
      const linked = await projects.find({ 'github.repoId': body.repository.id, 'github.live': true }).limit(20).toArray();
      const pull = body.pull_request ? toPull(body.pull_request) : undefined;
      await Promise.all(linked.map((p) => syncRepository(p, pull)));
    }
  }
  res.json({ ok: true });
});

// --- Connecting -----------------------------------------------------------------------------------------------

export const githubRouter = Router();

const COOKIE = { name: 'github_repos_state', path: '/api/github' };

/** Back to the profile page by way of /login, which the Android app leaves to the browser (see routes/auth.ts) */
function finish(res: Response, result: string) {
  res.clearCookie(COOKIE.name, { path: COOKIE.path });
  res.redirect(`/login?next=${encodeURIComponent(`/profile?section=security&repos=${result}`)}`);
}

const installUrl = (state: string) =>
  `${env.githubOauthUrl}/apps/${encodeURIComponent(env.githubAppSlug!)}/installations/new?state=${state}`;

async function mayConnect(req: Request) {
  const userId = await sessionUserId(req);
  if (!userId) return null;
  const { users } = await collections();
  return users.findOne({ _id: userId, isDemo: { $ne: true } }, { projection: { _id: 1 } });
}

// Sends the browser to GitHub: to approve and be recognised, or with ?choose=1 straight to choosing repositories
githubRouter.get('/connect', async (req, res) => {
  if (!githubAppReady()) return finish(res, 'not_configured');
  const user = await mayConnect(req);
  if (!user) {
    res.redirect('/login');
    return;
  }
  const state = randomBytes(24).toString('hex');
  // Tied to this account, and checked again on the way back
  res.cookie(COOKIE.name, `${state}.${user._id.toHexString()}`, {
    httpOnly: true,
    secure: env.isProduction,
    sameSite: 'lax',
    path: COOKIE.path,
    maxAge: 30 * 60 * 1000,
  });
  if (req.query.choose === '1') {
    res.redirect(installUrl(state));
    return;
  }
  const url = new URL(`${env.githubOauthUrl}/login/oauth/authorize`);
  url.search = new URLSearchParams({
    client_id: env.githubAppClientId!,
    redirect_uri: `${env.appUrl}/api/github/callback`,
    state,
  }).toString();
  res.redirect(url.toString());
});

githubRouter.get('/callback', async (req, res) => {
  if (!githubAppReady()) return finish(res, 'not_configured');
  const [expected, userHex] = String(req.cookies?.[COOKIE.name] ?? '').split('.');
  const { state, code, setup_action: setup, error } = req.query;
  // Also when someone installs the app from GitHub's own page: only a connection started here is trusted
  if (!expected || state !== expected) return finish(res, 'failed');
  const user = await mayConnect(req);
  if (!user || user._id.toHexString() !== userHex) return finish(res, 'failed');
  if (error) return finish(res, 'cancelled');
  // An organisation member asked an owner to approve; there is nothing to read until they do
  if (setup === 'request') return finish(res, 'requested');
  if (typeof code !== 'string') return finish(res, 'failed');

  try {
    const connection = await connectionFromCode(code);
    if (connection.installations.length === 0) {
      // Approved, but no repositories shared yet: choose them now. GitHub then comes back here
      if (!setup) {
        res.redirect(installUrl(expected));
        return;
      }
      return finish(res, 'failed');
    }
    const { users } = await collections();
    await users.updateOne({ _id: user._id }, { $set: { githubRepos: connection } });
    finish(res, 'connected');
  } catch (err) {
    console.error('Connecting GitHub repositories failed:', err instanceof Error ? err.message : err);
    finish(res, 'failed');
  }
});

githubRouter.use(requireUser('Not signed in'));

async function connectionOf(res: Response) {
  const { users } = await collections();
  const user = await users.findOne({ _id: currentUserId(res) }, { projection: { githubRepos: 1, isDemo: 1 } });
  return { connection: user?.githubRepos ?? null, isDemo: Boolean(user?.isDemo) };
}

githubRouter.get('/', async (_req, res) => {
  const { connection, isDemo } = await connectionOf(res);
  const access: GitHubAccess = {
    available: githubAppReady() && !isDemo,
    login: connection?.login ?? null,
    accounts: (connection?.installations ?? []).map((i) => ({ name: i.account, isOrganization: i.isOrganization })),
  };
  res.json(access);
});

/** Runs a read from GitHub, answering with its explanation when GitHub refuses */
async function answer(res: Response, read: () => Promise<object>) {
  try {
    res.json(await read());
  } catch (err) {
    if (!(err instanceof GitHubError)) throw err;
    res.status(502).json({ error: err.message });
  }
}

githubRouter.get('/repos', async (_req, res) => {
  const { connection } = await connectionOf(res);
  if (!connection || !githubAppReady()) {
    res.json({ repos: [] });
    return;
  }
  await answer(res, async () => ({ repos: await listRepositories(connection) }));
});

githubRouter.get('/repos/:id/languages', async (req, res) => {
  const { connection } = await connectionOf(res);
  const name = String(req.query.name ?? '');
  if (!connection || !githubAppReady() || !/^[\w.-]+\/[\w.-]+$/.test(name)) {
    res.json({ languages: [] });
    return;
  }
  await answer(res, async () => ({ languages: await repositoryLanguages(connection, Number(req.params.id), name) }));
});

githubRouter.delete('/', async (_req, res) => {
  await forgetGitHubConnection(currentUserId(res));
  res.json({ ok: true });
});
