// Fast checks of the rules that need no database: run with `npm run test:server`
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cardsFinishedBy, mergeCommitLog, parseGitHubRepo } from '../src/github.ts';
import { checkLink, isPublicAddress, judge } from '../src/link-check.ts';
import { readJoinCode } from '../src/join-code.ts';
import { tidyRanges } from '../src/routes/availability.ts';
import { setFree, sharedTimes } from '../../client/src/lib/freeTime.ts';
import { isOlder, updateNeeded } from '../../client/src/lib/appVersion.ts';
import { qrCode } from '../../client/src/lib/qr.ts';
import { heatmapSvg, localDay, safeTimeZone } from '../src/heatmap-svg.ts';

test('commit messages finish the cards they name, and only after a finishing word', () => {
  assert.deepEqual([...cardsFinishedBy('done C-12')], [12]);
  assert.deepEqual([...cardsFinishedBy('Fixes c3 and C-4, closes C-9')], [3, 4, 9]);
  assert.deepEqual([...cardsFinishedBy('completed C-1 & C-2')], [1, 2]);
  assert.deepEqual([...cardsFinishedBy('Add login (C-5)')], []);
  assert.deepEqual([...cardsFinishedBy('resolves #12')], []);
});

test('the commit log keeps each commit once, newest first, and is capped', () => {
  const at = (d: number) => new Date(Date.UTC(2026, 0, d)).toISOString();
  const merged = mergeCommitLog(
    [{ sha: 'a', githubId: 1, at: at(1) }, { sha: 'b', githubId: 1, at: at(2) }],
    [{ sha: 'b', githubId: 1, at: at(2) }, { sha: 'c', githubId: 2, at: at(3) }]
  );
  assert.deepEqual(merged.map((c) => c.sha), ['c', 'b', 'a']);
  const many = Array.from({ length: 2500 }, (_, i) => ({ sha: `s${i}`, githubId: 1, at: new Date(Date.UTC(2026, 0, 1) + i * 1000).toISOString() }));
  assert.equal(mergeCommitLog(undefined, many).length, 2000);
});

test('only github.com repository links are read', () => {
  assert.equal(parseGitHubRepo('https://github.com/team/app.git'), 'team/app');
  assert.equal(parseGitHubRepo('https://gitlab.com/team/app'), null);
  assert.equal(parseGitHubRepo('not a link'), null);
});

test('days follow the person’s time zone, and unknown zones fall back to UTC', () => {
  const lateEvening = new Date('2026-12-26T20:00:00Z');
  assert.equal(localDay(lateEvening, 'UTC'), '2026-12-26');
  assert.equal(localDay(lateEvening, 'Asia/Kolkata'), '2026-12-27');
  assert.equal(safeTimeZone('Mars/Base'), 'UTC');
  assert.equal(safeTimeZone(undefined), 'UTC');
});

test('the heatmap picture escapes names and counts active days', () => {
  const svg = heatmapSvg({
    name: '<script>alert(1)</script>',
    handle: 'x',
    hackathons: [],
    activity: [{ at: '2026-12-20T10:00:00Z', kind: 'commit' }],
    timeZone: 'UTC',
    now: new Date('2026-12-26T12:00:00Z'),
  });
  assert.ok(svg.startsWith('<svg'));
  assert.ok(!svg.includes('<script>'));
  assert.match(svg, /1 active day in the last year/);
});

test('costs split to the exact cent, and the fewest payments settle them', async () => {
  const { splitCents, settle, parseMoney } = await import('../../client/src/lib/money.ts');
  assert.deepEqual(splitCents(100, [1, 1, 1]), [34, 33, 33]);
  assert.deepEqual(splitCents(1000, [2, 1, 0]), [667, 333, 0]);
  for (const total of [1, 99, 12345, 99_999_999_999]) {
    assert.equal(splitCents(total, [3, 7, 11, 13]).reduce((a, b) => a + b, 0), total);
  }
  assert.equal(parseMoney('1,250.50'), 125050);
  assert.equal(parseMoney('0'), null);
  assert.equal(parseMoney('12.345'), null);

  const [a, b, c] = ['a', 'b', 'c'].map((id) => ({ id, name: id.toUpperCase() }));
  const expense = (paidBy: typeof a, amount: number, splitAmong: (typeof a)[]) => ({ id: `${amount}`, title: 'x', amount, paidBy, splitAmong, addedBy: '', createdAt: '' });
  const expenses = [expense(a, 9000, [a, b, c]), expense(b, 3000, [b, c])];
  const plain = settle({ currency: 'INR', expenses, prize: null }, [a, b, c]);
  // A paid 90 and owes 30; B paid 30 and owes 45; C owes 45
  assert.deepEqual(plain.rows.map((r) => r.balance), [6000, -1500, -4500]);
  assert.deepEqual(plain.transfers.map((t) => [t.from.id, t.to.id, t.amount]), [['c', 'a', 4500], ['b', 'a', 1500]]);

  // The prize pays the costs back first, then splits the rest by share
  const won = settle({ currency: 'INR', expenses, prize: { amount: 20000, refundFirst: true, shares: { a: 2 } } }, [a, b, c]);
  assert.deepEqual(won.transfers, []);
  assert.deepEqual(won.rows.map((r) => r.refund), [9000, 3000, 0]);
  assert.deepEqual(won.rows.map((r) => r.prize), [4000, 2000, 2000]);

  // A prize smaller than the costs still leaves everyone's sums even
  const small = settle({ currency: 'INR', expenses, prize: { amount: 5001, refundFirst: true, shares: {} } }, [a, b, c]);
  assert.equal(small.rows.reduce((n, r) => n + r.balance, 0), 0);
  assert.equal(small.rows.reduce((n, r) => n + r.refund + r.prize, 0), 5001);
  // Someone who left still owes for an expense, but gets no prize
  const left = settle({ currency: 'INR', expenses, prize: { amount: 6000, refundFirst: false, shares: {} } }, [a, b]);
  assert.deepEqual(left.rows.map((r) => [r.id, r.prize]), [['a', 3000], ['b', 3000], ['c', 0]]);
});

test('streaks count days in a row, and today may still be empty', async () => {
  const { streaksOf } = await import('../src/activity.ts');
  const days = new Set(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-24', '2026-12-25']);
  assert.deepEqual(streaksOf(days, '2026-12-26'), { current: 2, longest: 3 });
  assert.deepEqual(streaksOf(days, '2026-12-27'), { current: 0, longest: 3 });
  assert.deepEqual(streaksOf(new Set(), '2026-12-27'), { current: 0, longest: 0 });
});

test('a followed event reminds about registration, or its start when it gives no registration date', async () => {
  const { followDate } = await import('../src/event-reminders.ts');
  const now = Date.parse('2026-12-10T00:00:00Z');
  const event = { registrationDeadline: '2026-12-12T00:00:00Z', kickoffDate: '2026-12-15T00:00:00Z', submissionDeadline: '2026-12-20T00:00:00Z' };
  assert.equal(followDate(event, now)?.label, 'Registration closes');
  assert.equal(followDate({ ...event, registrationDeadline: null }, now)?.label, 'It starts');
  assert.equal(followDate({ ...event, registrationDeadline: '2026-12-01T00:00:00Z' }, now), null);
});

test('deadlines are counted in calendar days, and are overdue from the minute they pass', async () => {
  const { describeDeadline, isOverdue } = await import('../../client/src/lib/utils.ts');
  const noon = new Date();
  noon.setHours(12, 0, 0, 0);
  const at = (hours: number) => new Date(noon.getTime() + hours * 3_600_000).toISOString();
  test.mock.timers.enable({ apis: ['Date'], now: noon });
  try {
    assert.equal(describeDeadline(at(10)), 'Due today');
    assert.equal(describeDeadline(at(13)), 'Due tomorrow');
    assert.equal(describeDeadline(at(-2)), 'Was due earlier today');
    assert.equal(describeDeadline(at(-13)), 'Was due yesterday');
    const overdue = (h: number) => isOverdue({ status: 'in_progress', submissionDeadline: at(h) });
    assert.deepEqual([overdue(1), overdue(-1), overdue(-20)], [false, true, true]);
    assert.equal(isOverdue({ status: 'submitted', submissionDeadline: at(-20) }), false);
  } finally {
    test.mock.timers.reset();
  }
});

test('calendar text escapes what the format reserves', async () => {
  const { buildCalendar } = await import('../src/calendar.ts');
  assert.match(buildCalendar('a;b,c', []), /X-WR-CALNAME:a\\;b\\,c\r\n/);
});

test('a file whose store drops the connection ends that download, not the server', async () => {
  const { sendStream } = await import('../src/send-stream.ts');
  const { Writable } = await import('node:stream');
  const res = new Writable({ write: (_c, _e, done) => done() });
  const broken = new ReadableStream<Uint8Array>({ pull: (c) => c.error(new Error('dropped')) });
  await sendStream(broken, res as never);
  assert.ok(res.destroyed);
});

test('QR codes match ones another encoder made and a scanner read', () => {
  const print = (text: string) =>
    createHash('sha256').update(qrCode(text).map((r) => r.map(Number).join('')).join('\n')).digest('hex').slice(0, 16);
  assert.equal(print('HI'), 'c5eab2c2fe1a4e59');
  assert.equal(print('https://hack-crew.vercel.app/invite/ABCD-EFGH'), '9c22a6343bd6173c');
  assert.throws(() => qrCode('x'.repeat(107)));
});

test('join codes are read however they are typed', () => {
  assert.equal(readJoinCode('abcd-efgh'), 'ABCDEFGH');
  assert.equal(readJoinCode(' ABCD EFGH '), 'ABCDEFGH');
  assert.equal(readJoinCode('ABCD-EFG0'), null);
  assert.equal(readJoinCode('x'.repeat(43)), null);
});

test('the link check only connects to public addresses', async () => {
  for (const bad of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '::1', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '64:ff9b::7f00:1', '2002:7f00:1::', 'nonsense']) {
    assert.equal(isPublicAddress(bad), false, bad);
  }
  for (const good of ['8.8.8.8', '140.82.112.3', '2606:4700::1111']) assert.equal(isPublicAddress(good), true, good);
  for (const url of ['http://127.0.0.1/', 'http://localhost/', 'http://2130706433/', 'http://0x7f.1/', 'http://[::1]/', 'http://[::ffff:7f00:1]/', 'http://169.254.169.254/latest/meta-data', 'ftp://example.com/', 'https://example.com:8443/', 'file:///etc/passwd']) {
    const found = await checkLink(url);
    assert.equal(found.state, 'broken', url);
    assert.match(found.message, /cannot reach/, url);
  }
});

test('answers are explained for the site they come from', () => {
  assert.equal(judge(404, 'github.com').state, 'private');
  assert.equal(judge(404, 'example.com').state, 'broken');
  assert.equal(judge(403, 'devpost.com').state, 'unsure');
  assert.equal(judge(200, 'github.com').state, 'ok');
  assert.equal(judge(401, 'youtube.com', true).state, 'private');
  assert.equal(judge(503, 'example.com').state, 'broken');
});

test('free hours are joined, trimmed and taken away', () => {
  const now = 100_000 * 60_000;
  assert.deepEqual(tidyRanges([[100_120, 100_180], [100_000, 100_120], [10, 20], [900_000, 900_060]], now), [[100_000, 100_180]]);
  assert.deepEqual(setFree([[0, 180]], 60, 120, false), [[0, 60], [120, 180]]);
  assert.deepEqual(setFree([[0, 60], [120, 180]], 60, 120, true), [[0, 180]]);
});

test('shared times put the whole team first, then the soonest', () => {
  const person = (name: string, ranges: [number, number][] | null) => ({ operativeId: name, name, isMe: false, ranges });
  const times = sharedTimes([person('A', [[0, 300]]), person('B', [[60, 240]]), person('C', [[120, 600]]), person('D', null)], 0);
  assert.deepEqual(times[0], { start: 120, end: 240, names: ['A', 'B', 'C'] });
  assert.deepEqual(times.slice(1).map((t) => [t.start, t.end, t.names.join('')]), [[60, 240, 'AB'], [120, 300, 'AC']]);
  // Time already gone does not count, nor less than an hour together
  assert.deepEqual(sharedTimes([person('A', [[0, 300]]), person('B', [[60, 240]])], 200), []);
  assert.deepEqual(sharedTimes([person('A', [[0, 300]])], 0), []);
});

test('an old app is told to update, and one signed with the old key to reinstall', () => {
  assert.ok(isOlder('1.9', '1.10') && !isOlder('1.10', '1.9') && !isOlder('1.4', '1.4.0'));
  assert.equal(updateNeeded('1.0', '1.4'), 'reinstall');
  assert.equal(updateNeeded('1.2', '1.4'), 'reinstall');
  assert.equal(updateNeeded('1.3', '1.4'), 'update');
  assert.equal(updateNeeded('1.4', '1.4'), 'none');
  assert.equal(updateNeeded('1.5', '1.4'), 'none');
});
