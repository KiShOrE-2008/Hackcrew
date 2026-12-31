/*
 * Adding a hackathon from an Unstop or Devpost link. Unstop and Groq are stand-ins on this computer; nothing reaches
 * the real sites. The browser's time zone is fixed, so the dates in the form can be checked exactly.
 */
import { expect, test, type Page } from '@playwright/test';
import { MongoClient, ObjectId } from 'mongodb';
import { createServer } from 'node:http';

test.use({ timezoneId: 'Asia/Kolkata', locale: 'en-GB' });

const unstopEvent = (title: string, rounds: { title: string; end_date: string }[]) => ({
  data: {
    competition: {
      title,
      region: 'hybrid',
      seo_url: 'https://unstop.com/hackathons/devhack-80-1881869',
      regnRequirements: { end_regn_dt: '2027-01-11T23:59:00+05:30', min_team_size: 3, max_team_size: 5 },
      rounds: rounds.map((r) => ({ is_hidden: 0, is_inactive: 0, details: [r] })),
    },
  },
});

async function standIn(port: number, reply: (path: string, body: any) => { status?: number; json: unknown }) {
  const seen: { path: string; body: any }[] = [];
  const service = createServer((req, res) => {
    let text = '';
    req.on('data', (d) => (text += d));
    req.on('end', () => {
      const body = text ? JSON.parse(text) : null;
      seen.push({ path: req.url!, body });
      const { status = 200, json } = reply(req.url!, body);
      res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(json));
    });
  });
  await new Promise<void>((r) => service.listen(port, '127.0.0.1', r));
  return { seen, close: () => { service.closeAllConnections(); service.close(); } };
}

const apiPort = (baseURL: string) => Number(new URL(baseURL).port) - 1000;
const noSideways = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

async function openForm(page: Page) {
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'Add hackathon' }).first().click();
  return page.getByRole('dialog', { name: 'Add a hackathon' });
}

test('an Unstop link fills in the form, and the person picks the deadline', async ({ page, request, baseURL }) => {
  expect((await request.post('/api/import-event', { data: { link: 'https://unstop.com/o/abcd' } })).status()).toBe(401);
  const unstop = await standIn(apiPort(baseURL!) - 4, (path) =>
    path.endsWith('/1881869')
      ? { json: unstopEvent('DevHack 8.0', [{ title: 'Round 1: Design', end_date: '2027-01-10T23:59:00+05:30' }, { title: 'Final Submission', end_date: '2027-02-07T18:00:00+05:30' }]) }
      : path.endsWith('/2222222')
        ? { json: unstopEvent('Second Hack', []) }
        : path.endsWith('/3333333')
          ? { json: { data: { competition: null } } }
          : { status: 500, json: {} }
  );
  try {
    expect((await page.request.post('/api/auth/demo')).status()).toBe(201);
    const form = await openForm(page);
    const link = form.getByLabel('Unstop or Devpost link');
    const team = await form.getByLabel('Your team name').inputValue();

    // Enter reads the link; it does not add the hackathon
    await link.fill('Join us! https://unstop.com/hackathons/devhack-80-1881869?utm_medium=Share');
    await link.press('Enter');
    await expect(form.getByText('Filled in from Unstop.')).toContainText('Teams of 3 to 5.');
    expect(unstop.seen[0].path).toBe('/api/public/competition/1881869');
    await expect(form.getByLabel('Hackathon name')).toHaveValue('DevHack 8.0');
    await expect(form.getByLabel('Your team name')).toHaveValue(team);
    await expect(form.getByRole('button', { name: /^Format:/ })).toHaveAttribute('value', 'hybrid');
    await expect(form.getByLabel('Event website')).toHaveValue('https://unstop.com/hackathons/devhack-80-1881869');
    await expect(form.getByRole('button', { name: /^Registration closes:/ })).toHaveAttribute('value', '2027-01-11T23:59');
    // Never guessed
    await expect(form.getByRole('button', { name: /^Submission deadline:/ })).toHaveAttribute('value', '');
    const round = form.getByRole('button', { name: 'Final Submission' });
    await round.click();
    await expect(round).toHaveAttribute('aria-pressed', 'true');
    await expect(form.getByRole('button', { name: /^Submission deadline:/ })).toHaveAttribute('value', '2027-02-07T18:00');
    for (const width of [320, 700, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await noSideways(page);
      expect(await form.evaluate((el) => [...el.querySelectorAll('*')].filter((c) => c.getBoundingClientRect().right > innerWidth + 1).length)).toBe(0);
      await page.screenshot({ path: `test-results/screens/import-unstop-${width}.png` });
    }

    // Another link does not keep the first one's deadline
    await link.fill('https://unstop.com/hackathons/second-2222222');
    await form.getByRole('button', { name: 'Fill in' }).click();
    await expect(form.getByLabel('Hackathon name')).toHaveValue('Second Hack');
    await expect(form.getByRole('button', { name: /^Submission deadline:/ })).toHaveAttribute('value', '');
    await expect(form.getByText('Unstop lists no rounds')).toBeVisible();

    // Failures say what to do, and leave the form alone
    for (const [url, says] of [
      ['https://unstop.com/hackathons/gone-3333333', 'no event at this link'],
      ['https://unstop.com/hackathons/down-4444444', 'did not give the details'],
      ['https://unstop.com/hackathons', 'not a link to one Unstop event'],
      ['https://example.com/hack', 'Only links to an Unstop or Devpost event'],
      ['hello', 'Paste the whole link'],
    ]) {
      await link.fill(url);
      await form.getByRole('button', { name: 'Fill in' }).click();
      await expect(form.getByRole('alert')).toContainText(says);
      await expect(form.getByLabel('Hackathon name')).toHaveValue('Second Hack');
    }

    await form.getByRole('button', { name: 'Add hackathon' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Second Hack' })).toBeVisible();
    const { hackathons } = await (await page.request.get('/api/hackathons')).json();
    const saved = hackathons.find((h: { title: string }) => h.title === 'Second Hack');
    expect(saved).toMatchObject({ mode: 'hybrid', registrationDeadline: '2027-01-11T18:29:00.000Z', submissionDeadline: null });

    // Someone hammering it is stopped before Unstop is
    let last = 0;
    for (let i = 0; i < 25; i++) last = (await page.request.post('/api/import-event', { data: { link: 'https://unstop.com/o/abcd' } })).status();
    expect(last).toBe(429);
    expect(unstop.seen.length).toBeLessThanOrEqual(20);
  } finally {
    unstop.close();
  }
});

test('a Devpost link asks for the page text, and reads the deadline with and without AI', async ({ page, baseURL }) => {
  const groq = await standIn(apiPort(baseURL!) - 3, () => ({
    json: { choices: [{ message: { content: JSON.stringify({ title: 'AI Agents Challenge', mode: 'online', deadline: 'Jan 20, 2027 at 6:00pm UTC' }) } }] },
  }));
  const client = await MongoClient.connect(process.env.E2E_MONGODB_URI || 'mongodb://127.0.0.1:27017');
  try {
    await page.request.post('/api/auth/demo');
    const { user } = await (await page.request.get('/api/auth/me')).json();
    let form = await openForm(page);
    const start = async () => {
      await form.getByLabel('Unstop or Devpost link').fill('https://ai-agents-2027.devpost.com/?ref=x');
      await form.getByRole('button', { name: 'Fill in' }).click();
      await expect(form.getByLabel('Hackathon name')).toHaveValue('Ai Agents 2027');
    };
    await start();
    const text = form.getByLabel('Text from the Devpost page');
    await text.fill('AI Agents Challenge\nBuild something useful\nDeadline\nJan 15, 2027 @ 5:00pm PST\nOnline');
    await expect(form.getByRole('button', { name: /^Submission deadline:/ })).toHaveAttribute('value', '2027-01-16T06:30');
    await expect(form.getByText('Deadline filled in from')).toBeVisible();
    await expect(form.getByRole('button', { name: /^Format:/ })).toHaveAttribute('value', 'online');
    await expect(form.getByLabel('Event website')).toHaveValue('https://ai-agents-2027.devpost.com/');
    // Demo accounts are not offered AI
    await expect(form.getByRole('button', { name: 'Read it with AI' })).toHaveCount(0);

    await client.db(process.env.E2E_MONGODB_DB).collection('users').updateOne({ _id: new ObjectId(user.id as string) }, { $set: { isDemo: false }, $unset: { expiresAt: '' } });
    form = await openForm(page);
    await start();
    await text.fill('AI Agents Challenge by asha@example.org, see https://example.org/rules\nSend your project in before Jan 20, 2027 at 6:00pm UTC');
    await expect(form.getByText('No submission deadline found')).toBeVisible();
    await expect(form.getByText('to Groq, an outside AI service')).toBeVisible();
    expect(groq.seen).toHaveLength(0);
    await form.getByRole('button', { name: 'Read it with AI' }).click();
    await expect(form.getByRole('button', { name: /^Submission deadline:/ })).toHaveAttribute('value', '2027-01-20T23:30');
    await expect(form.getByLabel('Hackathon name')).toHaveValue('AI Agents Challenge');
    const sent = groq.seen[0].body.messages[1].content as string;
    expect(sent).not.toContain('asha@');
    expect(sent).not.toContain('example.org/rules');

    // A date the page does not say is not believed
    await text.fill('AI Agents Challenge. A long page about building agents, without any dates on it at all.');
    await form.getByRole('button', { name: 'Read it with AI' }).click();
    await expect(form.getByText('No submission deadline found')).toBeVisible();
    await page.setViewportSize({ width: 320, height: 800 });
    await noSideways(page);
    await page.screenshot({ path: 'test-results/screens/import-devpost-320.png' });
  } finally {
    groq.close();
    await client.close();
  }
});
