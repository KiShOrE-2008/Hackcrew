/*
 * Reads one event from Unstop's public address (/api/public/, which its robots.txt allows). It is not documented,
 * so every field may be missing or change; people can always type the details instead. Only an event id is taken from
 * what someone pastes: the address opened is always Unstop's own.
 */
import { z } from 'zod';
import { env } from './env.js';
import type { EventImport, HackathonMode } from '../../client/src/lib/types.js';

const TIMEOUT_MS = 8000;

/** The event id in an Unstop link: the number in a page's address, or the code of a Share link (unstop.com/o/…) */
export function unstopId(link: string): string | null {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol) || !/^(www\.)?unstop\.com$/.test(url.hostname)) return null;
  const short = /^\/o\/([A-Za-z0-9]{4,16})\/?$/.exec(url.pathname);
  // Pages of one round go on after the event's own part: /hackathons/name-1234567/offline-round/7654321
  return short?.[1] ?? /^\/[a-z-]+\/(?:[^/]*-)?(\d{4,10})(?:\/|$)/.exec(url.pathname)?.[1] ?? null;
}

const date = z.string().nullish().catch(null);
const size = z.number().int().positive().nullish().catch(null);
const answerSchema = z.object({
  data: z.object({
    competition: z
      .object({
        title: z.string(),
        type: z.string().nullish().catch(null),
        region: z.string().nullish().catch(null),
        seo_url: z.string().nullish().catch(null),
        regnRequirements: z.object({ end_regn_dt: date, min_team_size: size, max_team_size: size }).nullish().catch(null),
        rounds: z
          .array(
            z.object({
              is_hidden: z.unknown(),
              is_inactive: z.unknown(),
              details: z.array(z.object({ title: z.string(), end_date: date })).nullish().catch(null),
            })
          )
          .catch([]),
      })
      .nullable(),
  }),
});

const MODES: Record<string, HackathonMode> = { online: 'online', offline: 'offline', hybrid: 'hybrid' };

/** Only dates that carry their time zone: any other would be read in the server's */
function toIso(value: string | null | undefined) {
  if (!value || !/T.*(Z|[+-]\d\d:?\d\d)$/.test(value)) return null;
  const at = new Date(value);
  return isNaN(at.getTime()) ? null : at.toISOString();
}

/** What Unstop answered, as the form needs it; null when there is no such event */
export function readUnstop(json: unknown, link: string): EventImport | null {
  const event = answerSchema.parse(json).data.competition;
  if (!event) return null;
  const regn = event.regnRequirements;
  const page = new URL(event.seo_url?.startsWith('https://unstop.com/') ? event.seo_url : link);
  return {
    title: event.title.replace(/\s+/g, ' ').trim().slice(0, 200),
    // Without the tracking that Share links carry
    url: page.origin + page.pathname,
    mode: MODES[event.region ?? ''] ?? null,
    registrationDeadline: toIso(regn?.end_regn_dt),
    teamSize: regn?.max_team_size ? { min: regn.min_team_size ?? 1, max: regn.max_team_size } : null,
    // Unstop does not say which round's end is the submission deadline, so the person chooses
    rounds: event.rounds
      .filter((r) => !r.is_hidden && !r.is_inactive)
      .flatMap((r) => r.details ?? [])
      .flatMap((d) => {
        const ends = toIso(d.end_date);
        return ends ? [{ title: d.title.replace(/\s+/g, ' ').trim().slice(0, 120), ends }] : [];
      })
      .slice(0, 10),
  };
}

export async function fetchUnstop(id: string, link: string) {
  const res = await fetch(`${env.unstopUrl}/api/public/competition/${encodeURIComponent(id)}`, {
    headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0 (compatible; HackcrewImport/1.0)' },
    redirect: 'error',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Unstop answered ${res.status}`);
  return readUnstop(await res.json(), link);
}
