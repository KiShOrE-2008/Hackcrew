// Adding a hackathon from an Unstop or Devpost link: the rules, which need no database or network
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readUnstop, unstopId } from '../src/unstop.ts';
import { quoted } from '../src/routes/ai.ts';
import { readDates, readEventLink, readEventText } from '../../client/src/lib/eventText.ts';

test('only links to one event on Unstop itself give an id', () => {
  assert.equal(unstopId('https://unstop.com/hackathons/devhack-80-parsec-70-iit-dharwad-1881869?lb=x&utm_medium=Share'), '1881869');
  assert.equal(unstopId('https://www.unstop.com/hackathons/zenithon-20-1891302/offline-round/1506265'), '1891302');
  assert.equal(unstopId('https://unstop.com/o/LK7Q8Aa?utm_source=a'), 'LK7Q8Aa');
  for (const bad of [
    'https://unstop.com/hackathons', 'https://unstop.com.evil.example/hackathons/a-1881869', 'https://evil.example/unstop.com/a-1881869',
    'https://unstop.com@evil.example/hackathons/a-1881869', 'ftp://unstop.com/hackathons/a-1881869', 'https://unstop.com/o/../api', 'nonsense',
  ]) assert.equal(unstopId(bad), null, bad);
});

const event = (extra: object = {}) => ({
  data: {
    competition: {
      title: ' DevHack  8.0 ',
      region: 'hybrid',
      seo_url: 'https://unstop.com/hackathons/devhack-80-1881869',
      regnRequirements: { end_regn_dt: '2027-01-11T23:59:00+05:30', min_team_size: 3, max_team_size: 5 },
      rounds: [
        { is_hidden: 0, is_inactive: 0, details: [{ title: 'Submission', end_date: '2027-01-10T23:59:00+05:30' }] },
        { is_hidden: 1, is_inactive: 0, details: [{ title: 'Secret', end_date: '2027-01-10T23:59:00+05:30' }] },
        { is_hidden: 0, is_inactive: 0, details: [{ title: 'No zone', end_date: '2027-01-10 23:59:00' }] },
      ],
      ...extra,
    },
  },
});

test('an Unstop answer becomes form details, and missing or odd fields are left out', () => {
  const link = 'https://unstop.com/o/LK7Q8Aa?utm_source=a';
  assert.deepEqual(readUnstop(event(), link), {
    title: 'DevHack 8.0',
    url: 'https://unstop.com/hackathons/devhack-80-1881869',
    mode: 'hybrid',
    registrationDeadline: '2027-01-11T18:29:00.000Z',
    teamSize: { min: 3, max: 5 },
    rounds: [{ title: 'Submission', ends: '2027-01-10T18:29:00.000Z' }],
  });
  const bare = readUnstop(event({ region: 'moon', seo_url: 'https://evil.example/', regnRequirements: null, rounds: 'none' }), link);
  assert.deepEqual(bare, { title: 'DevHack 8.0', url: 'https://unstop.com/o/LK7Q8Aa', mode: null, registrationDeadline: null, teamSize: null, rounds: [] });
  assert.equal(readUnstop({ data: { competition: null } }, link), null);
  assert.throws(() => readUnstop({ hello: 1 }, link));
});

test('links are told apart, also inside a shared sentence', () => {
  assert.equal(readEventLink('Join me! https://unstop.com/o/LK7Q8Aa.')?.site, 'unstop');
  assert.deepEqual(readEventLink('ai-agents-2027.devpost.com/rules'), { site: 'devpost', url: 'https://ai-agents-2027.devpost.com/', title: 'Ai Agents 2027' });
  assert.equal(readEventLink('https://devpost.com/software/x')?.site, 'other');
  assert.equal(readEventLink('https://help.devpost.com/')?.site, 'other');
  assert.equal(readEventLink('hello there'), null);
});

test('a pasted deadline is filled in only when the text gives all of it', () => {
  const at = (text: string) => readEventText(text).deadline?.at ?? null;
  assert.equal(at('Deadline\nJan 15, 2027 @ 11:45pm GMT+5:30\nOnline'), '2027-01-15T18:15:00.000Z');
  assert.equal(at('Deadline: Jan 15, 2027 @ 5:00pm PST'), '2027-01-16T01:00:00.000Z');
  assert.equal(at('Submissions due 15th January 2027, 17:30 (UTC)'), '2027-01-15T17:30:00.000Z');
  assert.equal(at('Submission period: December 1, 2026 at 9:00am EST – January 15, 2027 at 12:00am EST'), '2027-01-15T05:00:00.000Z');
  assert.equal(at('Registration deadline: Jan 2, 2027 5:00pm UTC\nSubmission deadline: Jan 9, 2027 5:00pm UTC'), '2027-01-09T17:00:00.000Z');
  // Not all there: shown as written, never guessed
  for (const part of ['Jan 15, 2027', 'Jan 15 at 5:00pm PST', 'Jan 15, 2027 5:00pm', 'Jan 15, 2027 5:00pm PT', 'Feb 31, 2027 5:00pm UTC', 'Jan 15, 2027 13:00pm UTC']) {
    const { deadline } = readEventText(`Deadline: ${part}`);
    assert.ok(deadline && deadline.at === null, part);
  }
  assert.equal(readEventText('Winners announced Jan 15, 2027 5:00pm UTC').deadline, null);
  assert.equal(readEventText('Deadline: decide 5 things').deadline, null);
  assert.equal(readEventText('Deadline soon\nIn-person').mode, 'offline');
  assert.equal(readDates('no dates')[0], undefined);
});

test('an AI answer counts only when the page says it', () => {
  assert.equal(quoted('Jan 15,  2027 @ 5:00pm PST', 'Deadline\nJan 15, 2027 @ 5:00pm\nPST'), 'Jan 15, 2027 @ 5:00pm PST');
  assert.equal(quoted('Jan 16, 2027', 'Deadline Jan 15, 2027'), '');
});
