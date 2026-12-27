import { env } from './env.js';
import type { GitHubCommit, GitHubPull, ProjectGitHub } from '../../client/src/lib/types.js';

/** "owner/name" from a github.com repository link, or null for anything else */
export function parseGitHubRepo(url: string | undefined | null) {
  if (!url) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (!/^(www\.)?github\.com$/i.test(parsed.hostname)) return null;
  const [owner, name] = parsed.pathname.split('/').filter(Boolean);
  if (!owner || !name || !/^[\w.-]+$/.test(owner) || !/^[\w.-]+$/.test(name)) return null;
  return `${owner}/${name.replace(/\.git$/i, '')}`;
}

export class GitHubError extends Error {
  constructor(
    message: string,
    readonly status = 0
  ) {
    super(message);
  }
  /** The repository or installation is not there for us (any more), as opposed to GitHub having a bad moment */
  get gone() {
    return this.status === 404 || this.status === 422;
  }
}

export const NOT_READABLE =
  'Repository not found. If it is private, someone who can open it has to pick it from their connected GitHub (Edit → Choose from GitHub).';

/** Links from the API are shown as-is, so only github.com pages are kept */
const githubPage = (url: string, fallback: string) => (url.startsWith('https://github.com/') ? url : fallback);

interface CallOptions {
  // Whose access to use; the server's optional GITHUB_TOKEN otherwise
  token?: string;
  method?: 'GET' | 'POST';
  body?: object;
}

export async function githubCall<T>(path: string, { token = env.githubToken, method = 'GET', body }: CallOptions = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${env.githubApiUrl}${path}`, {
      method,
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'Hackcrew',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new GitHubError('GitHub could not be reached. Try again in a minute.');
  }
  if (res.status === 404) throw new GitHubError(NOT_READABLE, 404);
  if (res.status === 403 || res.status === 429) {
    throw new GitHubError(
      token === env.githubToken
        ? 'GitHub is limiting requests right now. Try again later (the server owner can set GITHUB_TOKEN to raise the limit).'
        : 'GitHub refused this read or is limiting requests right now. Try again later.',
      res.status
    );
  }
  if (!res.ok) throw new GitHubError(`GitHub answered with an error (${res.status}). Try again later.`, res.status);
  return (await res.json()) as T;
}

interface RawRepo {
  private: boolean;
  description: string | null;
  default_branch: string;
  stargazers_count: number;
  forks_count: number;
  open_issues_count: number;
  language: string | null;
  pushed_at: string | null;
}
interface RawCommit {
  sha: string;
  html_url: string;
  commit: { message: string; author: { name: string; date: string } | null };
  author: { login: string; id: number } | null;
}

/** One commit on the default branch, kept for the activity heatmaps: who (GitHub's account id) and when */
export interface CommitStamp {
  sha: string;
  githubId: number;
  at: string;
}

// The commits shown on the project page; the heatmaps get every commit read
const SHOWN_COMMITS = 8;
const COMMITS_READ = 100;
export interface RawPull {
  number: number;
  title: string;
  state: 'open' | 'closed';
  merged_at: string | null;
  updated_at: string;
  html_url: string;
  user: { login: string } | null;
}

export const toPull = (p: RawPull): GitHubPull => ({
  number: p.number,
  title: p.title.slice(0, 200),
  state: p.merged_at ? 'merged' : p.state,
  author: p.user?.login ?? 'unknown',
  updatedAt: p.updated_at,
  mergedAt: p.merged_at,
  url: githubPage(p.html_url, 'https://github.com'),
});

/**
 * Repository details, the latest commits on the default branch and the most recently updated pull requests.
 * Without a token from someone's connection only public repositories are read, even if GITHUB_TOKEN could open more
 */
export async function readRepository(
  repo: string,
  token?: string,
  // More than one page reads older commits too, for the heatmaps; done once, when a repository is first read
  commitPages = 1
): Promise<Pick<ProjectGitHub, 'info' | 'commits' | 'pulls' | 'private'> & { commitLog: CommitStamp[]; messages: CommitMessage[] }> {
  const info = await githubCall<RawRepo>(`/repos/${repo}`, { token });
  if (info.private && !token) throw new GitHubError(NOT_READABLE, 404);
  const [commits, pulls] = await Promise.all([
    githubCall<RawCommit[]>(`/repos/${repo}/commits?per_page=${COMMITS_READ}`, { token }).catch((err) => {
      // How GitHub answers for a repository with nothing in it yet
      if (err instanceof GitHubError && err.status === 409) return [];
      throw err;
    }),
    githubCall<RawPull[]>(`/repos/${repo}/pulls?state=all&sort=updated&direction=desc&per_page=30`, { token }),
  ]);
  // Older pages, one after another, until a short page; a failure keeps what was read so far
  const older: RawCommit[] = [];
  for (let page = 2, last = commits; page <= commitPages && last.length === COMMITS_READ; page++) {
    last = await githubCall<RawCommit[]>(`/repos/${repo}/commits?per_page=${COMMITS_READ}&page=${page}`, { token }).catch(() => []);
    older.push(...last);
  }
  return {
    private: info.private,
    info: {
      description: info.description ?? '',
      defaultBranch: info.default_branch,
      stars: info.stargazers_count,
      forks: info.forks_count,
      openIssues: info.open_issues_count,
      language: info.language,
      pushedAt: info.pushed_at,
    },
    commits: commits.slice(0, SHOWN_COMMITS).map(
      (c): GitHubCommit => ({
        sha: c.sha.slice(0, 7),
        message: c.commit.message.split('\n')[0].slice(0, 200),
        author: c.author?.login ?? c.commit.author?.name ?? 'unknown',
        date: c.commit.author?.date ?? '',
        url: githubPage(c.html_url, `https://github.com/${repo}/commit/${c.sha}`),
      })
    ),
    pulls: pulls.map(toPull),
    // Commits GitHub could not match to an account (an unknown email) have no author and are left out
    messages: [...commits, ...older].map((c) => ({ sha: c.sha, message: c.commit.message.slice(0, 2000), at: c.commit.author?.date ?? '' })),
    commitLog: [...commits, ...older].flatMap((c) =>
      c.author?.id && c.commit.author?.date ? [{ sha: c.sha, githubId: c.author.id, at: c.commit.author.date }] : []
    ),
  };
}

/** A commit's full message, read to find cards it finishes; not stored */
export interface CommitMessage {
  sha: string;
  message: string;
  at: string;
}

// How many pages of commits the first read of a repository goes back
export const BACKFILL_PAGES = 5;

// The newest commits kept per project; a busy repository keeps its last few months
export const MAX_COMMIT_LOG = 2000;

/** The commits already kept and those just read, each once, newest first */
export function mergeCommitLog(kept: CommitStamp[] | undefined, read: CommitStamp[]) {
  const bySha = new Map<string, CommitStamp>();
  for (const c of [...read, ...(kept ?? [])]) if (!bySha.has(c.sha)) bySha.set(c.sha, c);
  return [...bySha.values()].sort((a, b) => b.at.localeCompare(a.at)).slice(0, MAX_COMMIT_LOG);
}

// "done C-12", "fixes c12", "closes C-3 and C-4": a finishing word, then one or more card numbers
const FINISHES = /\b(?:close[sd]?|fix(?:e[sd])?|done|finish(?:e[sd])?|resolve[sd]?|complete[sd]?)\b[:\s]+((?:c-?\d{1,5}(?:\s*(?:,|and|&)\s*)?)+)/gi;

/** The card numbers a commit message says it finishes */
export function cardsFinishedBy(message: string) {
  const numbers = new Set<number>();
  for (const match of message.matchAll(FINISHES)) {
    for (const ref of match[1].matchAll(/c-?(\d{1,5})/gi)) numbers.add(Number(ref[1]));
  }
  return numbers;
}
