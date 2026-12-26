/*
 * The activity features end to end: heatmap streaks, filter and badges, the team panel, countdown and lessons
 * learned on a hackathon, data export, and, for a public profile, the heatmap picture and the teammate search.
 * Demo accounts cannot be public, so one is turned into a regular public account straight in the test database.
 */
import { expect, test, type APIRequestContext, type BrowserContextOptions } from '@playwright/test';
import { MongoClient, ObjectId } from 'mongodb';

const MONGODB_URI = process.env.E2E_MONGODB_URI || 'mongodb://127.0.0.1:27017';

interface Account {
  api: APIRequestContext;
  storageState: BrowserContextOptions['storageState'];
  userId: string;
  hackathons: { id: string; status: string; title: string }[];
  projectId: string;
}

let viewer: Account;
let listed: Account;
const handle = `e2e-listed-${Date.now().toString(36)}`;
// Unique per run: GitHub ids are unique across accounts, and the setup runs again after a failed test
const GITHUB_ID = 700000 + Math.floor(Math.random() * 99999);

async function demoAccount(playwright: typeof import('@playwright/test'), baseURL: string): Promise<Account> {
  const api = await playwright.request.newContext({ baseURL });
  expect((await api.post('/api/auth/demo')).status()).toBe(201);
  const me = await (await api.get('/api/auth/me')).json();
  const { hackathons } = await (await api.get('/api/hackathons')).json();
  const { projects } = await (await api.get('/api/projects')).json();
  return { api, storageState: await api.storageState(), userId: me.user.id, hackathons, projectId: projects[0].id };
}

test.beforeAll(async ({ playwright, baseURL }) => {
  viewer = await demoAccount(playwright, baseURL!);
  listed = await demoAccount(playwright, baseURL!);
  // The second account becomes a regular, public account that is looking for a team, with commits on its project
  const client = await MongoClient.connect(MONGODB_URI);
  try {
    const db = client.db('hackcrew_e2e');
    const _id = new ObjectId(listed.userId);
    await db.collection('users').updateOne(
      { _id },
      {
        $set: { isDemo: false, handle, profilePublic: true, lookingForTeam: true, skills: ['Rust', 'Pitching'], githubId: String(GITHUB_ID) },
        $unset: { expiresAt: '' },
      }
    );
    const now = Date.now();
    const commitLog = Array.from({ length: 5 }, (_, i) => ({ sha: `e2e${i}`, githubId: GITHUB_ID, at: new Date(now - i * 86_400_000).toISOString() }));
    await db
      .collection('projects')
      .updateOne({ _id: new ObjectId(listed.projectId) }, { $set: { 'github.repo': 'e2e/demo', 'github.commitLog': commitLog } });
    await db.collection('users').updateOne({ _id }, { $set: { profileProjectIds: [new ObjectId(listed.projectId)] } });
  } finally {
    await client.close();
  }
});

test.afterAll(async () => {
  await viewer?.api.dispose();
  await listed?.api.dispose();
});

test('the profile heatmap shows totals, a filter and badges', async ({ browser }) => {
  const context = await browser.newContext({ storageState: viewer.storageState });
  const page = await context.newPage();
  await page.goto('/profile');
  const heatmap = page.locator('[aria-roledescription="activity heatmap"]');
  await expect(heatmap).toBeVisible();
  await expect(page.getByText(/active days?/).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Badges' })).toBeVisible();
  await expect(page.getByText('First hackathon')).toBeVisible();
  await expect(page.getByText(/^Next: /)).toBeVisible();

  // Keyboard: the last day opens its details, and the live region reads them
  await heatmap.focus();
  await page.keyboard.press('End');
  await expect(page.locator('p[aria-live="polite"]').first()).toContainText(/2026|2027/);
  await page.keyboard.press('Escape');
  await context.close();
});

test('commits count on the profile, and the filter can show only them', async ({ browser }) => {
  const { profile } = await (await listed.api.get('/api/profile/me')).json();
  expect(profile.activity.filter((a: { kind: string }) => a.kind === 'commit')).toHaveLength(5);

  const context = await browser.newContext({ storageState: listed.storageState });
  const page = await context.newPage();
  await page.goto('/profile');
  await expect(page.getByText(/5 commits/)).toBeVisible();
  const filter = page.locator('select').filter({ has: page.locator('option', { hasText: 'Commits' }) });
  await filter.selectOption('commit');
  await expect(page.getByText(/^5 active days · 5 commits$/)).toBeVisible();
  await context.close();
});

test('a hackathon shows team activity, open tasks and a countdown', async ({ browser }) => {
  const running = viewer.hackathons.find((h) => h.status === 'in_progress')!;
  const activity = await (await viewer.api.get(`/api/hackathons/${running.id}/activity`)).json();
  expect(Array.isArray(activity.activity)).toBe(true);

  const context = await browser.newContext({ storageState: viewer.storageState });
  const page = await context.newPage();
  await page.goto(`/dashboard/hackathons/${running.id}`);
  await expect(page.getByRole('heading', { name: 'Team activity' })).toBeVisible();
  await expect(page.locator('[aria-roledescription="team activity heatmap"]')).toBeVisible();
  await expect(page.getByText(/open tasks?/).first()).toBeVisible();

  await page.getByRole('button', { name: 'Countdown' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(/^until (submissions close|the final presentation)$/)).toBeVisible();
  await expect(dialog.getByText(/\d{2}:\d{2}:\d{2}/)).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Submission' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await context.close();
});

test('lessons learned are saved on a finished hackathon', async ({ browser }) => {
  const done = viewer.hackathons.find((h) => h.status === 'completed' || h.status === 'submitted')!;
  const context = await browser.newContext({ storageState: viewer.storageState });
  const page = await context.newPage();
  await page.goto(`/dashboard/hackathons/${done.id}`);
  await expect(page.getByRole('heading', { name: 'Lessons learned' })).toBeVisible();
  await page.getByRole('button', { name: 'Write notes' }).click();
  await page.getByLabel('What went well').fill('Live demo worked');
  await page.getByLabel('What to change next time').fill('Record the video earlier');
  await page.getByRole('button', { name: 'Save notes' }).click();
  await expect(page.getByText('Notes saved')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Record the video earlier')).toBeVisible();
  await context.close();
});

test('the data export is a JSON file of everything in the account', async () => {
  const res = await viewer.api.get('/api/profile/me/export');
  expect(res.status()).toBe(200);
  expect(res.headers()['content-disposition']).toContain('attachment');
  const data = await res.json();
  expect(data.hackathons).toHaveLength(viewer.hackathons.length);
  expect(data.projects.length).toBeGreaterThan(0);
  expect(JSON.stringify(data)).not.toContain('commitLog');
});

test('a public profile has a heatmap picture and shows it is looking for a team', async ({ browser, request }) => {
  const svg = await request.get(`/api/profile/${handle}/heatmap.svg`);
  expect(svg.status()).toBe(200);
  expect(svg.headers()['content-type']).toContain('image/svg+xml');
  const body = await svg.text();
  expect(body).toMatch(/^<svg/);
  expect(body).toContain('active day');
  expect((await request.get('/api/profile/nobody-here-e2e/heatmap.svg')).status()).toBe(404);

  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`/u/${handle}`);
  await expect(page.getByText('Looking for a team')).toBeVisible();
  await expect(page.getByText('Pitching')).toBeVisible();
  await context.close();
});

test('the teammate search finds people looking for a team by skill', async ({ browser }) => {
  const context = await browser.newContext({ storageState: viewer.storageState });
  const page = await context.newPage();
  await page.goto('/friends');
  await expect(page.getByRole('heading', { name: 'Find teammates' })).toBeVisible();
  await page.getByPlaceholder('React, design, Python…').fill('rust');
  await expect(page.getByText(`@${handle}`)).toBeVisible();
  await page.getByPlaceholder('React, design, Python…').fill('zz-no-such-skill');
  await expect(page.getByText(/Nobody looking for a team matches/)).toBeVisible();
  await context.close();
});

test('activity notifications are a topic that starts off', async () => {
  const res = await viewer.api.get('/api/push');
  expect(res.status()).toBe(200);
  const { prefs } = await res.json();
  expect(prefs.activity).toBe(false);
  expect(prefs.deadlines).toBe(true);
});

test('a team lists its hackathon on Discover, and another person adds it', async ({ browser }) => {
  const mine = listed.hackathons.find((h) => h.status === 'in_progress')!;
  // Listed from the lead's hackathon page
  const lead = await browser.newContext({ storageState: listed.storageState });
  const leadPage = await lead.newPage();
  await leadPage.goto(`/dashboard/hackathons/${mine.id}`);
  await leadPage.getByRole('button', { name: 'List on Discover' }).click();
  await expect(leadPage.getByText('Listed on Discover.')).toBeVisible();

  // Only public details are shared
  const { events } = await (await viewer.api.get('/api/events')).json();
  const event = events.find((e: { title: string }) => e.title === mine.title);
  expect(event).toBeTruthy();
  expect(JSON.stringify(event)).not.toMatch(/problemStatement|operatives|tasks/);

  // Someone else finds it and adds it
  const context = await browser.newContext({ storageState: viewer.storageState });
  const page = await context.newPage();
  await page.goto('/discover');
  await page.getByPlaceholder('AI, climate, Web3…').fill(mine.title.slice(0, 12));
  const card = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: mine.title }) }).filter({ hasText: 'Add to my hackathons' });
  await card.getByRole('button', { name: 'Add to my hackathons' }).click();
  await expect(page).toHaveURL(/\/dashboard\/hackathons\/[a-f0-9]{24}$/);
  await expect(page.getByRole('heading', { level: 1, name: mine.title })).toBeVisible();
  await expect(page.getByText('Added from')).toBeVisible();

  // Adding twice gives the same hackathon back
  const again = await viewer.api.post(`/api/events/${event.id}/add`);
  expect(again.status()).toBe(409);

  // The lead takes it off again
  await leadPage.reload();
  await leadPage.getByRole('button', { name: 'Take off Discover' }).click();
  await expect(leadPage.getByRole('button', { name: 'List on Discover' })).toBeVisible();
  const after = await (await viewer.api.get('/api/events')).json();
  expect(after.events.find((e: { id: string }) => e.id === event.id)).toBeUndefined();
  await lead.close();
  await context.close();
});
