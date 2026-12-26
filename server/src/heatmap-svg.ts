/*
 * A public profile's activity heatmap as an SVG picture, to put in a GitHub README, a portfolio or a résumé.
 * Same squares and colours as the heatmap on the profile page, for the last twelve months, in the person's time zone.
 */
import type { ProfileActivity, ProfileHackathon } from '../../client/src/lib/types.js';

const CELL = 10;
const GAP = 3;
const STEP = CELL + GAP;
const LEFT = 30;
const TOP = 44;
const WEEKS = 53;
const MAX_SPAN_DAYS = 60;
const DAY = 24 * 60 * 60 * 1000;

/** "YYYY-MM-DD" for an instant, in a time zone */
export function localDay(at: Date, timeZone: string) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}

/** A time zone name the server can use, or UTC */
export function safeTimeZone(timeZone: string | undefined) {
  if (!timeZone) return 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return timeZone;
  } catch {
    return 'UTC';
  }
}

// Calendar days as UTC midnights, so stepping a day is always 24 hours
const dayStart = (key: string) => Date.parse(`${key}T00:00:00Z`);
const keyOf = (t: number) => new Date(t).toISOString().slice(0, 10);

const escape = (s: string) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);
const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** Score per day, as on the page: 1 for taking part, 2 a task, 1 an update or commit, 3 a submission or win */
export function heatmapSvg(input: {
  name: string;
  handle: string;
  hackathons: Omit<ProfileHackathon, 'hidden'>[];
  activity: ProfileActivity[];
  timeZone: string;
  now?: Date;
}) {
  const { timeZone } = input;
  const today = dayStart(localDay(input.now ?? new Date(), timeZone));
  // Columns start on Sunday; the last one holds today
  const first = today - (WEEKS - 1) * 7 * DAY - new Date(today).getUTCDay() * DAY;
  const score = new Map<string, number>();
  const marks = new Map<string, 'ok' | 'warn'>();
  const add = (key: string, n: number) => score.set(key, (score.get(key) ?? 0) + n);
  const running = new Set<string>();

  for (const h of input.hackathons) {
    const start = dayStart(localDay(new Date(h.kickoffDate), timeZone));
    const finish = Math.max(
      start,
      ...[h.submissionDeadline, h.finalPresentationDate].filter((v): v is string => Boolean(v)).map((v) => dayStart(localDay(new Date(v), timeZone)))
    );
    for (let t = start; t <= Math.min(finish, start + (MAX_SPAN_DAYS - 1) * DAY); t += DAY) running.add(keyOf(t));
    if (h.submittedAt) {
      const k = localDay(new Date(h.submittedAt), timeZone);
      add(k, 3);
      if (!marks.has(k)) marks.set(k, 'ok');
    }
    const won = h.finalPresentationDate ?? h.submissionDeadline;
    if (h.result.outcome === 'winner' && won) {
      const k = localDay(new Date(won), timeZone);
      add(k, 3);
      marks.set(k, 'warn');
    }
  }
  for (const k of running) add(k, 1);
  for (const a of input.activity) add(localDay(new Date(a.at), timeZone), a.kind === 'task' ? 2 : 1);

  const level = (s: number) => (s <= 0 ? 0 : s === 1 ? 1 : s <= 3 ? 2 : s <= 6 ? 3 : 4);
  let active = 0;
  const cells: string[] = [];
  const months: string[] = [];
  for (let w = 0; w < WEEKS; w++) {
    for (let d = 0; d < 7; d++) {
      const t = first + (w * 7 + d) * DAY;
      if (t > today) continue;
      const k = keyOf(t);
      const s = score.get(k) ?? 0;
      if (s > 0) active++;
      const fill = marks.get(k) ?? `h${level(s)}`;
      cells.push(`<rect class="${fill}" x="${LEFT + w * STEP}" y="${TOP + d * STEP}" width="${CELL}" height="${CELL}" rx="2"/>`);
      // A month label over the week holding its 1st, unless too close to the right edge
      if (new Date(t).getUTCDate() === 1 && w < WEEKS - 2) {
        const label = new Date(t).toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
        months.push(`<text class="t3" x="${LEFT + w * STEP}" y="${TOP - 6}">${label}</text>`);
      }
    }
  }
  const width = LEFT + WEEKS * STEP - GAP + 10;
  const height = TOP + 7 * STEP - GAP + 28;
  const legendY = TOP + 7 * STEP + 12;
  const legend = [0, 1, 2, 3, 4]
    .map((l, i) => `<rect class="h${l}" x="${width - 10 - 34 - (5 - i) * STEP}" y="${legendY - 9}" width="${CELL}" height="${CELL}" rx="2"/>`)
    .join('');
  const title = `${input.name} on Hackcrew`;
  const summary = `${plural(active, 'active day')} in the last year`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escape(`${title}: ${summary}`)}">
<title>${escape(`${title}: ${summary}`)}</title>
<style>
text{font:11px -apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif}
.bg{fill:#ffffff;stroke:#e3e6ea}.t1{fill:#18213a;font-weight:600;font-size:13px}.t3{fill:#7c8598;font-size:10px}
.h0{fill:#e6e8e3}.h1{fill:#aeb9f3}.h2{fill:#7b8de6}.h3{fill:#4a5fd2}.h4{fill:#22349f}.ok{fill:#1b7c50}.warn{fill:#9a5c00}
@media (prefers-color-scheme: dark){.bg{fill:#191d26;stroke:#2a303c}.t1{fill:#e7e9ef}.t3{fill:#6f7789}
.h0{fill:#262b36}.h1{fill:#34459a}.h2{fill:#4b62d6}.h3{fill:#7d92f8}.h4{fill:#c2ccff}.ok{fill:#4cc38a}.warn{fill:#f0b44c}}
</style>
<rect class="bg" x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="8"/>
<text class="t1" x="${LEFT}" y="20">${escape(title)}</text>
<text class="t3" x="${width - 10}" y="20" text-anchor="end">${escape(summary)}</text>
${months.join('')}
<text class="t3" x="4" y="${TOP + 1 * STEP + 9}">Mon</text><text class="t3" x="4" y="${TOP + 3 * STEP + 9}">Wed</text><text class="t3" x="4" y="${TOP + 5 * STEP + 9}">Fri</text>
${cells.join('')}
<rect class="ok" x="${LEFT}" y="${legendY - 9}" width="${CELL}" height="${CELL}" rx="2"/><text class="t3" x="${LEFT + 14}" y="${legendY}">Submitted</text>
<rect class="warn" x="${LEFT + 74}" y="${legendY - 9}" width="${CELL}" height="${CELL}" rx="2"/><text class="t3" x="${LEFT + 88}" y="${legendY}">Won</text>
<text class="t3" x="${width - 10 - 34 - 5 * STEP - 4}" y="${legendY}" text-anchor="end">Less</text>${legend}<text class="t3" x="${width - 10}" y="${legendY}" text-anchor="end">More</text>
</svg>`;
}
