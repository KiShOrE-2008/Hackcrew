import type { UserDoc } from './models.js';

/**
 * The GitHub accounts that are this person's, to match commits to them: the one they sign in with and the one
 * they share repositories from (usually the same)
 */
export function githubIdsOf(user: Pick<UserDoc, 'githubId' | 'githubRepos'>) {
  const ids = new Set<number>();
  if (user.githubId && /^\d+$/.test(user.githubId)) ids.add(Number(user.githubId));
  if (user.githubRepos?.githubId) ids.add(user.githubRepos.githubId);
  return ids;
}
