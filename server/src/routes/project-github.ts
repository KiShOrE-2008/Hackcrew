/** The project's GitHub repository: reading it, and moving cards to Done for merged pull requests and finishing commits (mounted on projectsRouter, see projects.ts) */
import { Router } from 'express';
import { type Filter } from 'mongodb';
import { collections } from '../db.js';
import { env } from '../env.js';
import { currentUserId } from '../auth-middleware.js';
import { postFinishedCards } from '../discord.js';
import { type ProjectDoc } from '../models.js';
import {
  BACKFILL_PAGES,
  cardsFinishedBy,
  GitHubError,
  mergeCommitLog,
  readRepository,
} from '../github.js';
import { githubAppReady, repositoryAccess } from '../github-app.js';
import type {
  GitHubPull,
  ProjectTask,
} from '../../../client/src/lib/types.js';
import {
  GITHUB_SYNC_COOLDOWN_MS,
  notFound,
  accessibleById,
  githubEntry,
  githubOf,
  logged,
  quote,
  teamIds,
  fullView,
} from './project-shared.js';

export const githubSyncRouter = Router();

// --- GitHub -------------------------------------------------------------------

/** The repository read with the access of whoever connected it, while they are on the project; otherwise as anyone could */
async function readLinked(doc: ProjectDoc, repo: string, commitPages = 1) {
  if (doc.repoLinkedBy && githubAppReady() && teamIds(doc).has(doc.repoLinkedBy.toHexString())) {
    const { users } = await collections();
    const linker = await users.findOne({ _id: doc.repoLinkedBy }, { projection: { githubRepos: 1 } });
    const access = linker?.githubRepos && (await repositoryAccess(linker.githubRepos, repo));
    if (access) {
      const { token, repoId, installationId } = access;
      return { ...(await readRepository(repo, token, commitPages)), repoId, installationId, live: Boolean(env.githubAppWebhookSecret) };
    }
  }
  return { ...(await readRepository(repo, undefined, commitPages)), live: false };
}

/**
 * Reads the linked GitHub repository: details, latest commits and pull requests. Cards linked to a pull request that
 * has been merged move to Done. `news` is a pull request GitHub just told us about, which its lists may not show yet
 */
export async function syncRepository(current: ProjectDoc, news?: GitHubPull): Promise<{ doc: ProjectDoc; finished: number }> {
  const github = githubOf(current);
  if (!github) return { doc: current, finished: 0 };
  const { projects } = await collections();
  // Skipped if the link or its owner changed while GitHub was answering
  const unchanged: Filter<ProjectDoc> = {
    _id: current._id,
    'links.repoUrl': current.links.repoUrl,
    repoLinkedBy: current.repoLinkedBy ?? { $exists: false },
  };
  const latest = async () => (await projects.findOne({ _id: current._id })) ?? current;

  // The kept commits belong to the repository read before, if it was this one
  const kept = current.github?.repo.toLowerCase() === github.repo.toLowerCase() ? current.github.commitLog : undefined;
  const readShas = kept === undefined ? undefined : current.github?.readShas;
  let snapshot: Awaited<ReturnType<typeof readLinked>>;
  try {
    // A repository read for the first time also brings in its older commits
    snapshot = await readLinked(current, github.repo, kept?.length ? 1 : BACKFILL_PAGES);
  } catch (err) {
    if (!(err instanceof GitHubError)) throw err;
    // Keep what was read before and remember why this attempt failed, unless access to a private repository ended
    const lost = github.private && err.gone;
    const doc = await projects.findOneAndUpdate(
      unchanged,
      {
        $set: {
          github: {
            repo: github.repo,
            private: github.private,
            live: github.live && !lost,
            ...(current.github?.repoId && !lost
              ? { repoId: current.github.repoId, installationId: current.github.installationId }
              : {}),
            syncedAt: new Date(),
            error: err.message,
            info: lost ? null : github.info,
            commits: lost ? [] : github.commits,
            pulls: lost ? [] : github.pulls,
            commitLog: lost ? [] : (kept ?? []),
            ...(readShas && !lost ? { readShas } : {}),
          },
        },
      },
      { returnDocument: 'after' }
    );
    return { doc: doc ?? (await latest()), finished: 0 };
  }

  if (news) {
    const listed = snapshot.pulls.find((p) => p.number === news.number);
    if (!listed || listed.updatedAt < news.updatedAt) {
      snapshot.pulls = [news, ...snapshot.pulls.filter((p) => p.number !== news.number)];
    }
  }
  const merged = new Map(snapshot.pulls.filter((p) => p.state === 'merged').map((p) => [p.number, p]));
  // One that was already merged at the last read finished its cards then: a card moved back since stays where it is
  const mergedBefore = new Set(github.pulls.filter((p) => p.state === 'merged').map((p) => p.number));
  const byPull = current.tasks.filter(
    (t) => t.pullRequest && t.column !== 'done' && merged.has(t.pullRequest) && !mergedBefore.has(t.pullRequest)
  );
  // Commits new since the last read that say "done C-12"; the first read of a repository looks at none, so old
  // history never moves cards
  const seen = new Set([...(readShas ?? []), ...(kept ?? []).map((c) => c.sha)]);
  const named = new Map<number, { sha: string; at: string }>();
  if (readShas) {
    for (const m of snapshot.messages) {
      if (seen.has(m.sha)) continue;
      for (const n of cardsFinishedBy(m.message)) if (!named.has(n)) named.set(n, { sha: m.sha, at: m.at });
    }
  }
  const byCommit = current.tasks.filter((t) => t.number && t.column !== 'done' && named.has(t.number) && !byPull.includes(t));
  const finished = [...byPull, ...byCommit];
  const finishedAt = (t: ProjectTask) =>
    byCommit.includes(t) ? named.get(t.number!)!.at || new Date().toISOString() : (merged.get(t.pullRequest!)!.mergedAt ?? new Date().toISOString());
  const why = (t: ProjectTask) =>
    byCommit.includes(t)
      ? `moved ${quote(t.title)} to Done: commit ${named.get(t.number!)!.sha.slice(0, 7)} finished C-${t.number}`
      : `moved ${quote(t.title)} to Done: pull request #${t.pullRequest} was merged`;
  const { messages, ...stored } = snapshot;
  const set: Record<string, unknown> = {
    github: { repo: github.repo, syncedAt: new Date(), error: null, ...stored, commitLog: mergeCommitLog(kept, snapshot.commitLog), readShas: messages.map((m) => m.sha) },
  };
  finished.forEach((t, i) => {
    set[`tasks.$[c${i}].column`] = 'done';
    set[`tasks.$[c${i}].completedAt`] = finishedAt(t);
  });
  if (finished.length) set.updatedAt = new Date();
  const doc = await projects.findOneAndUpdate(
    {
      ...unchanged,
      // GitHub's messages and an open page can both get here for the same merge: only the first finishes the cards
      ...(finished.length
        ? { $and: finished.map((t) => ({ tasks: { $elemMatch: { id: t.id, column: { $ne: 'done' as const } } } })) }
        : {}),
    },
    {
      $set: set,
      ...(finished.length
        ? { $push: logged(...finished.map((t) => githubEntry(why(t)))) }
        : {}),
    },
    { ...(finished.length ? { arrayFilters: finished.map((t, i) => ({ [`c${i}.id`]: t.id })) } : {}), returnDocument: 'after' }
  );
  if (doc && finished.length) await postFinishedCards(doc, finished.map((t) => t.id), 'GitHub');
  return doc ? { doc, finished: finished.length } : { doc: await latest(), finished: 0 };
}

// Reads the repository again, or answers with the cached copy if it was read moments ago
githubSyncRouter.post('/:id/github/sync', async (req, res) => {
  const filter = accessibleById(req.params.id, res);
  if (!filter) return notFound(res);
  const { projects } = await collections();
  const current = await projects.findOne(filter);
  if (!current) return notFound(res);
  const github = githubOf(current);
  if (!github) {
    res.status(400).json({ error: 'Add a GitHub repository link (Edit → Code repository) first.' });
    return;
  }
  if (github.syncedAt && Date.now() - Date.parse(github.syncedAt) < GITHUB_SYNC_COOLDOWN_MS) {
    res.json({ project: await fullView(current, currentUserId(res)) });
    return;
  }
  const { doc, finished } = await syncRepository(current);
  res.json({ project: await fullView(doc, currentUserId(res)), finished });
});
