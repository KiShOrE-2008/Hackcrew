/*
 * Reads what an event page's copied text says, without sending it anywhere. Used for Devpost, which does not let
 * other sites read its pages. A date is only filled in when the text gives all of it: day, year, time and time zone.
 */
import type { HackathonMode } from './types';

export type EventLink =
  | { site: 'unstop'; url: string }
  // The name is a guess from the address, for the person to correct
  | { site: 'devpost'; url: string; title: string }
  | { site: 'other'; url: string };

/** The first web address in what was pasted: phones often share a sentence with the link in it */
export function readEventLink(text: string): EventLink | null {
  const found = /https?:\/\/\S+/i.exec(text)?.[0] ?? (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(text.trim()) ? `https://${text.trim()}` : null);
  if (!found) return null;
  let url: URL;
  try {
    url = new URL(found.replace(/[).,;!?'"]+$/, ''));
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^www\./, '');
  if (host === 'unstop.com') return { site: 'unstop', url: url.href };
  const slug = /^([a-z0-9-]+)\.devpost\.com$/.exec(host)?.[1];
  if (slug && !['help', 'info', 'secure', 'api', 'blog'].includes(slug)) {
    const title = slug
      .split('-')
      .filter(Boolean)
      .map((w) => w[0].toUpperCase() + w.slice(1))
      .join(' ');
    return { site: 'devpost', url: `https://${host}/`, title };
  }
  return { site: 'other', url: url.href };
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH =
  '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
const DAY = '(\\d{1,2})(?:st|nd|rd|th)?';
const YEAR = '(?:,?\\s*(\\d{4}))?';
const TIME = '(?:[\\s,@–-]*(?:at\\s+)?(\\d{1,2})(?::(\\d{2}))?\\s*([ap])\\.?m\\b\\.?|[\\s,@–-]*(?:at\\s+)?(\\d{1,2}):(\\d{2}))?';
/** Minutes ahead of UTC. IST is India's here; short names with no single meaning, such as PT, are left out */
const ZONES: Record<string, number> = {
  UTC: 0, GMT: 0, IST: 330, EST: -300, EDT: -240, CST: -360, CDT: -300, MST: -420, MDT: -360, PST: -480, PDT: -420,
  BST: 60, CET: 60, CEST: 120, SGT: 480, JST: 540, AEST: 600, AEDT: 660,
};

const ZONE = `(?:\\s*\\(?((?:gmt|utc)\\s*[+−-]\\s*\\d{1,2}(?::?\\d{2})?|${Object.keys(ZONES).join('|')})\\b\\)?)?`;
const DATE = new RegExp(`\\b(?:${MONTH}\\s+${DAY}|${DAY}\\s+${MONTH})(?!\\d)${YEAR}${TIME}${ZONE}`, 'gi');

function zoneMinutes(zone: string | undefined) {
  if (!zone) return null;
  const offset = /^(?:gmt|utc)\s*([+−-])\s*(\d{1,2})(?::?(\d{2}))?$/i.exec(zone);
  if (offset) return (offset[1] === '+' ? 1 : -1) * (Number(offset[2]) * 60 + Number(offset[3] ?? 0));
  return ZONES[zone.toUpperCase()] ?? null;
}

export interface FoundDate {
  // As the page writes it
  text: string;
  // Null when part of it is missing, so it cannot be known exactly
  at: string | null;
}

export function readDates(text: string): FoundDate[] {
  return [...text.matchAll(DATE)].map((m) => {
    const month = MONTHS.indexOf((m[1] ?? m[4]).slice(0, 3).toLowerCase());
    const day = Number(m[2] ?? m[3]);
    const year = Number(m[5]);
    const offset = zoneMinutes(m[11]);
    let hour = m[6] ? Number(m[6]) : m[9] ? Number(m[9]) : null;
    const minute = Number(m[7] ?? m[10] ?? 0);
    const found = { text: m[0].replace(/\s+/g, ' ').trim(), at: null };
    if (!year || hour === null || offset === null || minute > 59 || hour > (m[8] ? 12 : 23) || (m[8] && hour === 0)) return found;
    if (m[8]) hour = (hour % 12) + (m[8].toLowerCase() === 'p' ? 12 : 0);
    const wall = new Date(Date.UTC(year, month, day, hour, minute));
    // 31 February and the like
    if (wall.getUTCMonth() !== month) return found;
    return { ...found, at: new Date(wall.getTime() - offset * 60_000).toISOString() };
  });
}

/** The submission deadline the text names, if it does; a date that has no such label is never guessed at */
function findDeadline(lines: string[]): FoundDate | null {
  for (const [i, line] of lines.entries()) {
    if (/regist|judging|winner|feedback/i.test(line)) continue;
    const label = /\bdeadline\b|\bsubmissions?\s+(?:close|end|due)|\bdue\b/i.exec(line);
    const period = !label && /^\s*submissions?(?:\s+period)?\b/i.test(line);
    if (!label && !period) continue;
    const here = readDates(label ? line.slice(label.index) : line);
    // A label on a line of its own has its date just below
    const below = lines[i + 1] && !/regist|judging|winner|feedback/i.test(lines[i + 1]) ? readDates(lines[i + 1]) : [];
    const dates = here.length ? here : below;
    // A period is written with its start first
    if (dates.length) return period ? dates[dates.length - 1] : dates[0];
  }
  return null;
}

export function readEventText(text: string): { deadline: FoundDate | null; mode: HackathonMode | null } {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const modeLine = lines.find((l) => /^(online|in[- ]person|hybrid)$/i.test(l))?.toLowerCase();
  return {
    deadline: findDeadline(lines),
    mode: !modeLine ? null : modeLine === 'online' || modeLine === 'hybrid' ? modeLine : 'offline',
  };
}
