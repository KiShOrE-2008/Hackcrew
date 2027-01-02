/*
 * The activity features end to end: heatmap streaks, filter and badges, the team panel, countdown and lessons
 * learned on a hackathon, data export, and, for a public profile, the heatmap picture and the teammate search.
 * Demo accounts cannot be public, so one is turned into a regular public account straight in the test database.
 */
import { expect, test, type APIRequestContext, type BrowserContextOptions, type Page } from '@playwright/test';
import { MongoClient, ObjectId } from 'mongodb';
import { sign } from 'node:crypto';
import { createServer, type Server } from 'node:http';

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
    const db = client.db(process.env.E2E_MONGODB_DB);
    const _id = new ObjectId(listed.userId);
    await db.collection('users').updateOne(
      { _id },
      {
        $set: { isDemo: false, handle, profilePublic: true, lookingForTeam: true, skills: ['Rust', 'Pitching'], githubId: String(GITHUB_ID) },
        $unset: { expiresAt: '' },
      }
    );
    await db.collection('hackathons').updateMany({ ownerId: _id }, { $unset: { expiresAt: '' } });
    await db.collection('projects').updateMany({ ownerId: _id }, { $unset: { expiresAt: '' } });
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
  const filter = page.getByRole('button', { name: /^Count:/ });
  await filter.click();
  await page.getByRole('option', { name: /Commits/ }).click();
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
  await page.getByRole('tab', { name: 'Build' }).click();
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
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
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

// --- Comments, card numbers, commits, calendar, helpers -------------------------------------------------------

test('teammates comment on a hackathon task and a project card', async ({ browser }) => {
  const running = viewer.hackathons.find((h) => h.status === 'in_progress')!;
  const context = await browser.newContext({ storageState: viewer.storageState });
  const page = await context.newPage();
  await page.goto(`/dashboard/hackathons/${running.id}`);
  await page.getByRole('tab', { name: 'Build' }).click();
  await page.getByRole('button', { name: /^Comments on / }).first().click();
  await page.getByPlaceholder(/Add a comment/).fill('Can someone review this? https://example.com/pr');
  await page.getByRole('button', { name: 'Comment', exact: true }).click();
  await expect(page.getByText('Can someone review this?')).toBeVisible();
  await expect(page.getByRole('link', { name: 'https://example.com/pr' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: /^Comments on .*, 1$/ })).toBeVisible();

  // A project card shows its number and has the same thread
  await page.goto(`/projects/${viewer.projectId}`);
  await expect(page.getByText(/^C-\d+$/).first()).toBeVisible();
  await page.getByText(/^C-\d+$/).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Comments' })).toBeVisible();
  await dialog.getByPlaceholder(/Add a comment/).fill('Started on this');
  await dialog.getByRole('button', { name: 'Comment', exact: true }).click();
  await expect(dialog.getByText('Started on this')).toBeVisible();
  await context.close();
});

test('a commit saying "done C-n" moves that card to Done', async () => {
  const repo = `e2e/demo-${Date.now().toString(36)}`;
  // The project already had its repository read once, so new commits count
  const client = await MongoClient.connect(MONGODB_URI);
  try {
    await client
      .db(process.env.E2E_MONGODB_DB)
      .collection('projects')
      .updateOne(
        { _id: new ObjectId(listed.projectId) },
        {
          $set: {
            'links.repoUrl': `https://github.com/${repo}`,
            github: { repo, syncedAt: null, error: null, info: null, commits: [], pulls: [], commitLog: [{ sha: 'old0', githubId: GITHUB_ID, at: new Date().toISOString() }], readShas: ['old0'] },
          },
          $unset: { repoLinkedBy: '' },
        }
      );
  } finally {
    await client.close();
  }
  const { project } = await (await listed.api.get(`/api/projects/${listed.projectId}`)).json();
  const card = project.tasks.find((t: { column: string; number?: number }) => t.column !== 'done' && t.number);
  expect(card).toBeTruthy();

  const commit = (sha: string, message: string) => ({
    sha,
    html_url: `https://github.com/${repo}/commit/${sha}`,
    commit: { message, author: { name: 'Demo', date: new Date().toISOString() } },
    author: { login: 'demo', id: GITHUB_ID },
  });
  const server: Server = createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    const url = req.url ?? '';
    if (url.startsWith(`/repos/${repo}/commits`)) {
      res.end(JSON.stringify([commit('new1', `Add the login screen\n\ndone C-${card.number}`), commit('old0', 'Start')]));
    } else if (url.startsWith(`/repos/${repo}/pulls`)) res.end('[]');
    else if (url.startsWith(`/repos/${repo}`)) {
      res.end(JSON.stringify({ private: false, description: '', default_branch: 'main', stargazers_count: 0, forks_count: 0, open_issues_count: 0, language: null, pushed_at: null }));
    } else {
      res.statusCode = 404;
      res.end('{}');
    }
  });
  await new Promise<void>((r) => server.listen((Number(process.env.E2E_PORT) || 5199) - 1001, '127.0.0.1', () => r()));
  try {
    const synced = await listed.api.post(`/api/projects/${listed.projectId}/github/sync`);
    expect(synced.status()).toBe(200);
    const after = (await synced.json()).project;
    expect(after.tasks.find((t: { id: string }) => t.id === card.id).column).toBe('done');
    expect(after.activity[0].text).toContain(`finished C-${card.number}`);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('a calendar link serves the deadlines until it is turned off', async ({ browser, request }) => {
  const context = await browser.newContext({ storageState: viewer.storageState });
  const page = await context.newPage();
  page.on('dialog', (d) => void d.accept());
  await page.goto('/profile?section=notifications');
  await page.getByRole('button', { name: 'Make a calendar link' }).click();
  const url = (await page.locator('code').filter({ hasText: '/api/calendar/' }).innerText()).trim();
  const feed = await request.get(url);
  expect(feed.status()).toBe(200);
  expect(feed.headers()['content-type']).toContain('text/calendar');
  const body = await feed.text();
  expect(body).toContain('BEGIN:VCALENDAR');
  expect(body).toContain('REFRESH-INTERVAL');
  expect(body).toContain(viewer.hackathons[0].title.slice(0, 20));
  await expect(page.getByRole('link', { name: 'Add to Google Calendar' })).toHaveAttribute('href', /calendar\.google\.com/);

  await page.reload();
  await page.getByRole('button', { name: 'Turn the link off' }).click();
  await expect(page.getByRole('button', { name: 'Make a calendar link' })).toBeVisible();
  expect((await request.get(url)).status()).toBe(404);
  await context.close();
});

test('suggested tasks come from the problem statement', async ({ browser }) => {
  const running = viewer.hackathons.find((h) => h.status === 'in_progress')!;
  const current = (await (await viewer.api.get(`/api/hackathons/${running.id}`)).json()).hackathon;
  const cleared = await viewer.api.put(`/api/hackathons/${running.id}`, {
    data: {
      ...current,
      tasks: [],
      domain: 'AI',
      problemStatement: 'Build an assistant for clinics.\n- Patients must be able to book a visit by voice\n- Doctors see a summary of each visit',
    },
  });
  expect(cleared.status()).toBe(200);

  const context = await browser.newContext({ storageState: viewer.storageState });
  const page = await context.newPage();
  await page.goto(`/dashboard/hackathons/${running.id}`);
  await page.getByRole('tab', { name: 'Build' }).click();
  await expect(page.getByRole('heading', { name: 'Suggested tasks' })).toBeVisible();
  await expect(page.getByText('Requirement: Patients must be able to book a visit by voice')).toBeVisible();
  await expect(page.getByText('Pick the model or API, and check its limits and cost')).toBeVisible();
  await page.getByRole('button', { name: /^Add \d+ tasks$/ }).click();
  await expect(page.getByText('Tasks added')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Delete task: Read the rules/ })).toBeVisible();
  await context.close();
});

test('a project write-up draft and a team day summary are put together from the data', async ({ browser }) => {
  const context = await browser.newContext({ storageState: viewer.storageState });
  const page = await context.newPage();
  await page.goto(`/projects/${viewer.projectId}`);
  await page.getByRole('button', { name: 'Write-up' }).click();
  const text = await page.locator('#writeup').inputValue();
  expect(text).toMatch(/^# .+/);
  expect(text).toContain('## What it does');
  expect(text).toContain('## Team');
  await page.keyboard.press('Escape');

  const running = viewer.hackathons.find((h) => h.status === 'in_progress')!;
  await page.goto(`/dashboard/hackathons/${running.id}`);
  await page.getByRole('tab', { name: 'Build' }).click();
  await expect(page.getByRole('heading', { name: 'Day summary' })).toBeVisible();
  await expect(page.locator('pre').filter({ hasText: 'Demo user:' })).toBeVisible();
  await context.close();
});

// --- Copy tasks, judging, idea board, reports -----------------------------------------------------------------

test('tasks can be copied from a past hackathon', async ({ browser }) => {
  const target = viewer.hackathons.find((h) => h.status === 'not_started') ?? viewer.hackathons[1];
  const current = (await (await viewer.api.get(`/api/hackathons/${target.id}`)).json()).hackathon;
  expect((await viewer.api.put(`/api/hackathons/${target.id}`, { data: { ...current, tasks: [] } })).status()).toBe(200);
  const context = await browser.newContext({ storageState: viewer.storageState });
  const page = await context.newPage();
  // The list arrives after the tab is opened, as on a slow connection
  await page.route('**/api/hackathons', async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  await page.goto(`/dashboard/hackathons/${target.id}`);
  await page.getByRole('tab', { name: 'Build' }).click();
  await page.getByRole('tab', { name: 'From a past hackathon' }).click();
  await expect(page.getByText('Loading your hackathons…')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Copy from:/ })).toBeVisible();
  await page.getByRole('button', { name: /^Add \d+ tasks?$/ }).click();
  await expect(page.getByText('Tasks added')).toBeVisible();
  const after = (await (await viewer.api.get(`/api/hackathons/${target.id}`)).json()).hackathon;
  expect(after.tasks.length).toBeGreaterThan(0);
  expect(after.tasks.every((t: { completed: boolean }) => !t.completed)).toBe(true);
  await context.close();
});

test("judges' scores are saved with the lessons learned and add up on the stats page", async ({ browser }) => {
  const done = viewer.hackathons.find((h) => h.status === 'completed' || h.status === 'submitted')!;
  const context = await browser.newContext({ storageState: viewer.storageState });
  const page = await context.newPage();
  await page.goto(`/dashboard/hackathons/${done.id}`);
  await page.getByRole('button', { name: /^(Write notes|Edit)$/ }).last().click();
  await page.getByLabel('What the judges said').fill('Great demo, unclear business model');
  await page.getByRole('button', { name: 'Add a score' }).click();
  await page.getByLabel('Criterion 1', { exact: true }).fill('Innovation');
  await page.getByLabel('Score for criterion 1').fill('7');
  await page.getByLabel('Maximum for criterion 1').fill('10');
  await page.getByRole('button', { name: 'Save notes' }).click();
  await expect(page.getByText('7/10')).toBeVisible();
  await page.goto('/stats');
  await expect(page.getByRole('heading', { name: 'What judges score you on' })).toBeVisible();
  await expect(page.getByText('70%')).toBeVisible();
  await context.close();
});

test('the idea board takes ideas and votes, and the chosen idea becomes the problem statement', async ({ browser }) => {
  const target = viewer.hackathons.find((h) => h.status === 'not_started') ?? viewer.hackathons[1];
  const current = (await (await viewer.api.get(`/api/hackathons/${target.id}`)).json()).hackathon;
  expect((await viewer.api.put(`/api/hackathons/${target.id}`, { data: { ...current, status: 'not_started' } })).status()).toBe(200);
  const context = await browser.newContext({ storageState: viewer.storageState });
  const page = await context.newPage();
  page.on('dialog', (d) => void d.accept());
  await page.goto(`/dashboard/hackathons/${target.id}`);
  await expect(page.getByRole('heading', { name: 'Idea board' })).toBeVisible();
  await page.getByLabel('Your idea').fill('Voice booking for clinics');
  await page.getByPlaceholder(/Details \(optional\)/).fill('Patients book a visit by talking');
  await page.getByRole('button', { name: 'Add idea' }).click();
  const vote = page.getByRole('button', { name: /Voice booking for clinics, 1 vote/ });
  await expect(vote).toHaveAttribute('aria-pressed', 'true');
  await vote.click();
  await expect(page.getByRole('button', { name: /Voice booking for clinics, 0 votes/ })).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: 'Build this one' }).click();
  await expect(page.getByText('Idea chosen')).toBeVisible();
  await expect(page.locator('#ps-heading').locator('..').locator('..')).toContainText('Patients book a visit by talking');
  await context.close();
});

test('a reported Discover listing can be reported once, and the admin page is closed to others', async ({ browser }) => {
  const mine = listed.hackathons.find((h) => h.status === 'in_progress')!;
  const listing = await listed.api.post(`/api/events/from-hackathon/${mine.id}`);
  expect(listing.status()).toBe(200);
  const { event } = await listing.json();
  const context = await browser.newContext({ storageState: viewer.storageState });
  const page = await context.newPage();
  await page.goto('/discover');
  const card = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: mine.title }) }).filter({ hasText: 'Report' });
  await card.getByRole('button', { name: 'Report' }).click();
  await card.getByRole('button', { name: 'Spam' }).click();
  await expect(card.getByText('Reported, thanks')).toBeVisible();
  expect((await viewer.api.post(`/api/events/${event.id}/report`, { data: { reason: 'spam' } })).status()).toBe(404);
  expect((await viewer.api.get('/api/admin/overview')).status()).toBe(404);
  await listed.api.delete(`/api/events/${event.id}`);
  await context.close();
});

// --- Reminders, leaderboard, money, guide, project pages, chat, offline ----------------------------------------

test('a Discover event can be followed for a reminder, and friends compare on the leaderboard', async ({ browser }) => {
  const mine = listed.hackathons.find((h) => h.status === 'in_progress')!;
  // Registration still open, so there is something to be reminded of
  const details = (await (await listed.api.get(`/api/hackathons/${mine.id}`)).json()).hackathon;
  const registrationDeadline = new Date(Date.now() + 2 * 86_400_000).toISOString();
  expect((await listed.api.put(`/api/hackathons/${mine.id}`, { data: { ...details, registrationDeadline } })).status()).toBe(200);
  const { event } = await (await listed.api.post(`/api/events/from-hackathon/${mine.id}`)).json();
  const context = await browser.newContext({ storageState: viewer.storageState });
  const page = await context.newPage();
  await page.goto('/discover');
  // An earlier test left the viewer a hackathon added from an older listing; this listing is new
  const card = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: mine.title }) });
  await card.getByRole('button', { name: 'Remind me' }).click();
  await expect(card.getByRole('button', { name: 'Reminder on' })).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(card.getByRole('button', { name: 'Reminder on' })).toBeVisible();
  await listed.api.delete(`/api/events/${event.id}`);
  await context.close();

  const own = await browser.newContext({ storageState: listed.storageState });
  const friends = await own.newPage();
  await friends.goto('/friends');
  await friends.getByRole('button', { name: 'Join the leaderboard' }).click();
  await expect(friends.getByText('None of your friends has joined yet.')).toBeVisible();
  await expect(friends.getByText('(you)')).toBeVisible();
  await own.close();
});

test('expenses are settled between teammates, and a prize pays them back first', async ({ browser }) => {
  const running = viewer.hackathons.find((h) => h.status === 'in_progress')!;
  const context = await browser.newContext({ storageState: viewer.storageState });
  const page = await context.newPage();
  await page.goto(`/dashboard/hackathons/${running.id}`);
  const panel = page.locator('section[aria-labelledby="money-heading"]');
  await panel.getByRole('button', { name: 'Add expense' }).click();
  await panel.getByLabel('What was it for?').fill('Domain name');
  await panel.getByLabel(/^Amount/).fill('30');
  await panel.getByRole('button', { name: 'Add expense' }).click();
  await expect(panel.getByRole('heading', { name: 'To settle up' })).toBeVisible();
  await expect(panel.getByText('10.00').first()).toBeVisible();
  await panel.getByRole('button', { name: 'Prize split' }).click();
  await panel.getByLabel('Prize money').fill('330');
  await panel.getByRole('button', { name: 'Save split' }).click();
  await expect(panel.getByText('Nobody owes anybody.')).toBeVisible();
  // 30 back to whoever paid, then 100 each
  await expect(panel.getByText('130.00')).toBeVisible();
  await page.reload();
  await expect(panel.getByText('130.00')).toBeVisible();
  await context.close();
});

test('the getting started guide shows what is left, and stays closed', async ({ browser }) => {
  const context = await browser.newContext({ storageState: listed.storageState });
  const page = await context.newPage();
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { name: 'Getting started' })).toBeVisible();
  await expect(page.getByText('Add a hackathon (done)')).toBeVisible();
  await page.getByRole('link', { name: 'Turn on notifications' }).click();
  await expect(page).toHaveURL(/section=notifications/);
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'Hide the getting started guide' }).click();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'All hackathons' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Getting started' })).toBeHidden();
  await context.close();
});

test('a published project page is open to everyone until it is unpublished', async ({ browser }) => {
  // The sample project expires with its demo account; this one belongs to a regular account now
  const client = await MongoClient.connect(MONGODB_URI);
  try {
    await client.db(process.env.E2E_MONGODB_DB).collection('projects').updateOne({ _id: new ObjectId(listed.projectId) }, { $unset: { expiresAt: '' } });
  } finally {
    await client.close();
  }
  const own = await browser.newContext({ storageState: listed.storageState });
  const page = await own.newPage();
  await page.goto(`/projects/${listed.projectId}`);
  const title = await page.getByRole('heading', { level: 1 }).innerText();
  await page.getByRole('button', { name: 'Publish page' }).click();
  await expect(page.getByRole('button', { name: 'Unpublish' })).toBeVisible();

  const anyone = await browser.newContext();
  const visitor = await anyone.newPage();
  await visitor.goto(`/p/${listed.projectId}`);
  await expect(visitor.getByRole('heading', { level: 1, name: title })).toBeVisible();
  await expect(visitor.getByRole('heading', { name: 'Team' })).toBeVisible();
  const body = await (await anyone.request.get(`/api/showcase/${listed.projectId}`)).text();
  expect(body).not.toMatch(/"tasks"|"notes"|"email"|activity/);

  await visitor.setViewportSize({ width: 320, height: 640 });
  expect(await visitor.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

  await page.getByRole('button', { name: 'Unpublish' }).click();
  await expect(page.getByRole('button', { name: 'Publish page' })).toBeVisible();
  await visitor.reload();
  await expect(visitor.getByRole('heading', { name: 'Project not available' })).toBeVisible();
  await own.close();
  await anyone.close();
});

test('teammates chat: messages, unread counts and edits reach the other person', async ({ browser }) => {
  const running = viewer.hackathons.find((h) => h.status === 'in_progress')!;
  // The second account joins the first one's team
  const client = await MongoClient.connect(MONGODB_URI);
  try {
    await client
      .db(process.env.E2E_MONGODB_DB)
      .collection('hackathons')
      .updateOne({ _id: new ObjectId(running.id) }, { $addToSet: { memberIds: new ObjectId(listed.userId) } });
  } finally {
    await client.close();
  }
  const a = await browser.newContext({ storageState: viewer.storageState });
  const pageA = await a.newPage();
  await pageA.goto(`/dashboard/hackathons/${running.id}`);
  await pageA.getByRole('button', { name: 'Chat' }).click();
  const chatA = pageA.getByRole('dialog');
  await chatA.getByLabel('Message', { exact: true }).fill(`Demo at noon @${handle}`);
  await pageA.keyboard.press('Enter');
  await expect(chatA.getByRole('log')).toContainText('Demo at noon');

  // Unread for the other person until they open it
  const b = await browser.newContext({ storageState: listed.storageState });
  const pageB = await b.newPage();
  await pageB.goto('/dashboard');
  await expect(pageB.getByRole('listitem').filter({ hasText: 'Shared' }).getByText('1 unread message')).toBeAttached();
  await pageB.goto(`/dashboard/hackathons/${running.id}?chat=1`);
  const chatB = pageB.getByRole('dialog');
  await expect(chatB.getByRole('log')).toContainText('Demo at noon');
  await chatB.getByLabel('Message', { exact: true }).fill('On my way');
  await pageB.keyboard.press('Enter');
  await expect(chatA.getByRole('log')).toContainText('On my way');
  expect((await (await listed.api.get('/api/chat/unread')).json()).rooms).toEqual([]);

  await pageB.setViewportSize({ width: 320, height: 640 });
  expect(await chatB.evaluate((el) => el.scrollWidth)).toBeLessThanOrEqual(320);

  // An edit and a deletion show up too
  await chatB.getByRole('button', { name: 'Edit your message: On my way' }).click({ force: true });
  await chatB.getByLabel('Message', { exact: true }).fill('There in five');
  await pageB.keyboard.press('Enter');
  await expect(chatA.getByRole('log')).toContainText('There in five (edited)');
  pageA.on('dialog', (d) => void d.accept());
  await chatA.getByRole('button', { name: /^Delete the message: There in five/ }).click({ force: true });
  await expect(chatB.getByRole('log')).toContainText('Message deleted');
  await expect(chatB.getByRole('log')).not.toContainText('There in five');
  await a.close();
  await b.close();
});

test('tasks can be ticked offline and are sent once back online; signing out erases the copy', async ({ browser, playwright, baseURL }) => {
  const account = await demoAccount(playwright, baseURL!);
  const running = account.hackathons.find((h) => h.status === 'in_progress')!;
  const context = await browser.newContext({ storageState: account.storageState });
  const page = await context.newPage();
  const read = async () => (await (await account.api.get(`/api/hackathons/${running.id}`)).json()).hackathon.tasks as { id: string; title: string; completed: boolean }[];
  const open = (await read()).find((t) => !t.completed)!;

  await page.goto('/dashboard');
  await page.getByRole('link', { name: running.title, exact: true }).last().click();
  const box = page.getByRole('checkbox', { name: open.title });
  await expect(box).not.toBeChecked();

  await context.setOffline(true);
  // The row itself, as people click it: the checkbox is visually hidden
  await page.locator('label').filter({ has: box }).click();
  await expect(page.getByText(/1 change waiting to send/)).toBeVisible();
  // Leaving and coming back offline shows the saved copy, with the tick
  await page.getByRole('link', { name: 'Hackathons', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'All hackathons' })).toBeVisible();
  await page.getByRole('link', { name: running.title, exact: true }).last().click();
  await expect(box).toBeChecked();
  expect((await read()).find((t) => t.id === open.id)!.completed).toBe(false);

  await context.setOffline(false);
  await expect.poll(async () => (await read()).find((t) => t.id === open.id)!.completed).toBe(true);
  await expect(box).toBeChecked();

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login/);
  const left = await page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const req = indexedDB.open('hackcrew-offline');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const count = req.result.transaction('answers').objectStore('answers').count();
          count.onsuccess = () => resolve(count.result);
        };
      })
  );
  expect(left).toBe(0);
  await account.api.dispose();
  await context.close();
});

/** Nothing wider than a small phone */
async function fitsPhone(page: Page) {
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
}

/** Changes a document straight in the test database */
async function change(collection: string, id: string, update: Record<string, unknown>) {
  const client = await MongoClient.connect(MONGODB_URI);
  try {
    await client.db(process.env.E2E_MONGODB_DB).collection(collection).updateOne({ _id: new ObjectId(id) }, update);
  } finally {
    await client.close();
  }
}

test('a teammate joins with the code, and both find the hours they share', async ({ browser, playwright, baseURL }) => {
  const own = listed.hackathons.find((h) => h.status === 'in_progress')!;
  await change('hackathons', own.id, { $unset: { expiresAt: '' } });
  const lead = await browser.newContext({ storageState: listed.storageState });
  const page = await lead.newPage();
  await page.goto(`/dashboard/hackathons/${own.id}`);
  await page.getByRole('button', { name: 'Show QR code' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('img', { name: /^QR code to join/ })).toBeVisible();
  const code = (await dialog.getByText(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/).innerText()).trim();
  await fitsPhone(page);

  // A new person types the code, in small letters
  const api = await playwright.request.newContext({ baseURL });
  const email = `joiner-${Date.now()}@example.test`;
  expect((await api.post('/api/auth/signup', { data: { name: 'Joiner', email, password: 'tall-lamp-river-7' } })).status()).toBe(201);
  const friend = await browser.newContext({ storageState: await api.storageState() });
  const pageB = await friend.newPage();
  await pageB.goto('/dashboard');
  await pageB.getByRole('button', { name: 'Join with a code' }).click();
  await pageB.getByLabel('Team code').pressSequentially(code.toLowerCase().replace('-', ''));
  await expect(pageB.getByLabel('Team code')).toHaveValue(code);
  await pageB.getByRole('button', { name: 'Find the team' }).click();
  await expect(pageB).toHaveURL(new RegExp(`/invite/${code}`));
  await pageB.getByRole('button', { name: /join|accept/i }).first().click();
  await expect(pageB).toHaveURL(new RegExp(`/dashboard/hackathons/${own.id}`));

  // Both mark tomorrow evening; the lead one hour less
  for (const p of [pageB, page]) {
    await p.setViewportSize({ width: 390, height: 800 });
    await p.goto(`/dashboard/hackathons/${own.id}`);
    await p.getByRole('tab', { name: 'Build' }).click();
    const panel = p.getByRole('region', { name: 'When are we free?' });
    await panel.getByRole('button', { name: 'Mark my hours' }).click();
    await panel.getByRole('group', { name: 'Day' }).getByRole('button').nth(1).click();
    await panel.getByRole('button', { name: 'Evening' }).click();
    await expect(panel.getByRole('button', { name: /^6 PM/ })).toHaveAttribute('aria-pressed', 'true');
    if (p === page) await panel.getByRole('button', { name: /^6 PM/ }).click();
  }
  const panel = page.getByRole('region', { name: 'When are we free?' });
  await expect(panel.getByRole('listitem').first()).toContainText(/7:00 PM – 12:00 AM.*2 of|7:00 PM – 12:00 AM.*Everyone is free/s);
  await fitsPhone(page);
  // Kept after a reload
  await pageB.reload();
  await expect(pageB.getByRole('region', { name: 'When are we free?' }).getByRole('listitem').first()).toContainText('7:00 PM');
  await api.dispose();
  await lead.close();
  await friend.close();
});

test('the submission check says which links judges cannot open', async ({ browser }) => {
  const site = createServer((req, res) => {
    res.writeHead(req.url === '/works' ? 200 : 404);
    res.end('page');
  }).listen(0, '127.0.0.1');
  await new Promise((r) => site.once('listening', r));
  const at = `http://127.0.0.1:${(site.address() as { port: number }).port}`;
  const running = viewer.hackathons.find((h) => h.status === 'in_progress')!;
  await change('hackathons', running.id, { $set: { submission: { repoUrl: `${at}/gone`, projectUrl: `${at}/works`, demoVideoUrl: '', deckUrl: '' } } });
  const context = await browser.newContext({ storageState: viewer.storageState });
  const page = await context.newPage();
  await page.goto(`/dashboard/hackathons/${running.id}`);
  await page.getByRole('tab', { name: 'Submit' }).click();
  await page.getByRole('button', { name: 'Check the links' }).click();
  await expect(page.getByText("1 link judges can't open. Fix it before you submit.")).toBeVisible();
  await expect(page.getByText('There is no page at this link.')).toBeVisible();
  await expect(page.getByText('It opens.', { exact: true })).toBeVisible();
  await fitsPhone(page);
  site.close();
  await context.close();
});

test('a certificate is kept with the result and shown on the public profile', async ({ browser }) => {
  const finished = listed.hackathons.find((h) => h.status === 'completed')!;
  await change('hackathons', finished.id, { $unset: { expiresAt: '' } });
  const context = await browser.newContext({ storageState: listed.storageState });
  const page = await context.newPage();
  await page.goto(`/dashboard/hackathons/${finished.id}`);
  await page.getByRole('button', { name: 'Add yours' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Finalist certificate');
  await page.getByLabel('Link to the certificate').fill('https://certs.example.com/42');
  await page.getByRole('button', { name: 'Add link' }).click();
  await expect(page.getByRole('link', { name: 'Finalist certificate' })).toHaveAttribute('href', 'https://certs.example.com/42');
  await fitsPhone(page);

  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(`/u/${handle}`);
  await expect(visitor.getByRole('link', { name: 'Finalist certificate' })).toBeVisible();
  await page.getByLabel('On my profile').click();
  await expect(page.getByLabel('On my profile')).not.toBeChecked();
  await visitor.reload();
  await expect(visitor.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(visitor.getByRole('link', { name: 'Finalist certificate' })).toHaveCount(0);
  page.on('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Remove Finalist certificate' }).click();
  await expect(page.getByText('Keep your certificate here')).toBeVisible();
  await visitor.context().close();
  await context.close();
});

test('one search finds hackathons, tasks, projects and people by keyboard', async ({ browser }) => {
  const own = viewer.hackathons[0];
  const { hackathon } = await (await viewer.api.get(`/api/hackathons/${own.id}`)).json();
  const task = hackathon.tasks[0].title as string;
  const context = await browser.newContext({ storageState: viewer.storageState });
  const page = await context.newPage();
  await page.goto('/friends');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.keyboard.press('Control+k');
  const box = page.getByRole('combobox', { name: 'Search everything' });
  await box.fill(task.slice(0, 12));
  await expect(page.getByRole('option', { name: task }).first()).toBeVisible();
  await page.getByRole('option', { name: task }).first().click();
  await expect(page).toHaveURL(/comments=/);

  // From one hackathon straight to another
  const other = viewer.hackathons.find((h) => !page.url().includes(h.id))!;
  await page.keyboard.press('Control+k');
  await box.fill(other.title);
  await expect(page.getByRole('listbox').getByRole('option').first()).toContainText(other.title);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(other.id));
  await expect(page.getByRole('heading', { level: 1, name: other.title })).toBeVisible();

  await page.setViewportSize({ width: 320, height: 640 });
  await page.getByRole('button', { name: 'Search everything' }).click();
  await box.fill(handle);
  await expect(page.getByRole('listbox').getByRole('option').first()).toContainText(handle);
  await fitsPhone(page);
  await page.keyboard.press('Escape');
  await expect(box).toHaveCount(0);
  await context.close();
});

test('publishing a project draws its link preview picture, with the award', async ({ browser, request }) => {
  const finished = listed.hackathons.find((h) => h.status === 'completed')!;
  await change('projects', listed.projectId, { $set: { hackathonId: new ObjectId(finished.id) }, $unset: { expiresAt: '' } });
  await change('hackathons', finished.id, { $set: { 'result.outcome': 'winner', 'result.placement': '' } });
  const context = await browser.newContext({ storageState: listed.storageState });
  const page = await context.newPage();
  await page.goto(`/projects/${listed.projectId}`);
  await page.getByRole('button', { name: 'Publish page' }).click();
  await expect(page.getByRole('img', { name: new RegExp(`^Preview: .*Winner at ${finished.title.slice(0, 5)}`) })).toBeVisible();
  const picture = await request.get(`/api/showcase/${listed.projectId}/card.jpg`);
  expect(picture.headers()['content-type']).toBe('image/jpeg');
  const bytes = await picture.body();
  expect(bytes.length).toBeLessThan(300 * 1024);

  // A new result makes a new picture the next time the owner looks
  await change('hackathons', finished.id, { $set: { 'result.placement': '1st place' } });
  await page.reload();
  await expect(page.getByRole('img', { name: /^Preview: .*1st place at/ })).toBeVisible();
  await page.getByRole('button', { name: 'Unpublish' }).click();
  await expect(page.getByRole('button', { name: 'Publish page' })).toBeVisible();
  expect((await request.get(`/api/showcase/${listed.projectId}/card.jpg`)).status()).toBe(404);
  await context.close();
});

test('a hackathon is added with three fields, and its page lists what is left to set up', async ({ browser }) => {
  // The regular account: demo accounts cannot invite people
  const context = await browser.newContext({ storageState: listed.storageState });
  const page = await context.newPage();
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'Add hackathon' }).first().click();
  const form = page.getByRole('dialog', { name: 'Add a hackathon' });
  await expect(form.getByLabel('Hackathon name')).toBeFocused();
  await expect(form.getByLabel('Your team name')).not.toHaveValue('');
  await expect(form.getByRole('button', { name: /^Track:/ })).toBeHidden();

  // A mistake in the folded part opens it instead of failing silently
  await form.getByLabel('Hackathon name').fill('Short Form Hack');
  await form.getByRole('button', { name: 'In 48 hours' }).click();
  await expect(form.getByRole('button', { name: /^Submission deadline:/ })).not.toHaveAttribute('value', '');
  await form.getByRole('button', { name: 'Add more details' }).click();
  await form.getByLabel('Event website').fill('not a link');
  await form.getByRole('button', { name: 'Add more details' }).click();
  await expect(form.getByLabel('Event website')).toBeHidden();
  await form.getByRole('button', { name: 'Add hackathon' }).click();
  await expect(form.getByLabel('Event website')).toBeFocused();
  await form.getByLabel('Event website').fill('');

  // When the server cannot save it, the form stays open with everything typed
  await page.route('**/api/hackathons', (route) =>
    route.request().method() === 'POST' ? route.fulfill({ status: 500, json: { error: 'Try again in a moment.' } }) : route.continue()
  );
  await form.getByRole('button', { name: 'Add hackathon' }).click();
  await expect(form.getByRole('alert')).toContainText('Try again in a moment.');
  await expect(form.getByLabel('Hackathon name')).toHaveValue('Short Form Hack');
  await page.unroute('**/api/hackathons');
  await form.getByRole('button', { name: 'Add hackathon' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Short Form Hack' })).toBeVisible();
  const setup = page.getByRole('region', { name: 'Finish setting up' });
  await expect(setup).toContainText('1 of 4 done');
  await setup.getByRole('button', { name: 'Invite your team' }).click();
  await expect(page.locator('#team-heading')).toBeInViewport();

  // Each step opens the edit form on its tab; the tabs work from the keyboard
  await setup.getByRole('button', { name: 'Add the problem statement' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit hackathon' });
  await edit.getByLabel('Description').fill('Build something short.');
  await edit.getByRole('tab', { name: 'Problem statement' }).press('ArrowRight');
  await expect(edit.getByRole('tab', { name: 'Basics' })).toBeFocused();
  await edit.getByLabel('Event website').fill('https://example.com');
  await edit.getByRole('button', { name: 'Save changes' }).click();
  await expect(setup).toContainText('3 of 4 done');
  await expect(page.getByText('Build something short.')).toBeVisible();

  await page.getByRole('button', { name: 'Add a date' }).click();
  await expect(edit.getByRole('button', { name: /^Final presentation:/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await setup.getByRole('button', { name: 'Hide the setup list' }).click();
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Short Form Hack' })).toBeVisible();
  await expect(setup).toBeHidden();

  await listed.api.delete(`/api/hackathons/${page.url().split('/').pop()}`);
  await context.close();
});

/** A stand-in service: answers every request with what `reply` returns for its path and body */
async function standIn(port: number, reply: (path: string, body: any) => unknown) {
  const seen: { path: string; body: any }[] = [];
  const service = createServer((req, res) => {
    let text = '';
    req.on('data', (d) => (text += d));
    req.on('end', () => {
      const body = text ? JSON.parse(text) : null;
      seen.push({ path: req.url!, body });
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(reply(req.url!, body)));
    });
  });
  await new Promise<void>((r) => service.listen(port, '127.0.0.1', r));
  return {
    seen,
    close: () => {
      service.closeAllConnections();
      service.close();
    },
  };
}

const apiPort = (baseURL: string) => Number(new URL(baseURL).port) - 1000;
const noSideways = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

test('a Discord channel and account are connected with codes, and finished tasks are posted', async ({ browser, baseURL, request }) => {
  const discord = await standIn(apiPort(baseURL!) - 2, (path) => (path === '/applications/@me' ? { id: '500', interactions_endpoint_url: null } : path === '/users/@me/channels' ? { id: '850' } : {}));
  const context = await browser.newContext({ storageState: listed.storageState });
  const page = await context.newPage();
  const command = (name: string, code: string) => {
    const body = JSON.stringify({
      id: '900', application_id: '500', type: 2, token: 't', guild_id: '700', channel: { id: '800', name: 'hack-team' },
      member: { user: { id: String(GITHUB_ID), username: 'asha.dev' } }, data: { name, options: [{ name: 'code', value: code }] },
    });
    const at = String(Math.floor(Date.now() / 1000));
    return request.post('/api/discord/interactions', {
      headers: { 'content-type': 'application/json', 'x-signature-timestamp': at, 'x-signature-ed25519': sign(null, Buffer.from(at + body), process.env.E2E_DISCORD_KEY!).toString('hex') },
      data: Buffer.from(body),
    });
  };
  try {
    await page.goto(`/dashboard/hackathons/${listed.hackathons.find((h) => h.status === 'in_progress')!.id}`);
    const panel = page.getByRole('region', { name: 'Discord' });
    await panel.getByRole('button', { name: 'Connect a channel' }).click();
    await expect(panel.getByRole('link', { name: 'Add the bot to your server' })).toHaveAttribute('href', /discord\.com\/oauth2\/authorize\?client_id=500/);
    await page.setViewportSize({ width: 320, height: 700 });
    await noSideways(page);
    await panel.scrollIntoViewIfNeeded();
    await panel.screenshot({ path: 'test-results/screens/discord-steps-320.png' });
    await page.setViewportSize({ width: 1280, height: 800 });
    expect((await command('connect', await panel.locator('code.select-all').innerText())).status()).toBe(200);
    // The page notices by itself
    await expect(panel).toContainText('#hack-team');
    await panel.screenshot({ path: 'test-results/screens/discord-connected.png' });

    const tasks = page.getByRole('region', { name: 'Tasks', exact: true });
    // The row itself, as people click it: the checkbox is visually hidden
    await tasks.locator('label').filter({ has: page.getByRole('checkbox', { checked: false }) }).first().click();
    await expect.poll(() => discord.seen.filter((r) => r.path === '/channels/800/messages').at(-1)?.body.content).toContain('finished');

    // A project has one too
    await page.goto(`/projects/${listed.projectId}`);
    await expect(panel).toContainText('finished cards and new teammates');
    await panel.getByRole('button', { name: 'Connect a channel' }).click();
    expect((await command('connect', await panel.locator('code.select-all').innerText())).status()).toBe(200);
    await expect(panel).toContainText('Finished cards and new teammates are posted in #hack-team');
    await page.setViewportSize({ width: 320, height: 700 });
    await noSideways(page);
    await panel.scrollIntoViewIfNeeded();
    await panel.screenshot({ path: 'test-results/screens/discord-project-320.png' });
    await page.setViewportSize({ width: 1280, height: 800 });
    await panel.screenshot({ path: 'test-results/screens/discord-project.png' });
    await panel.getByRole('button', { name: 'Disconnect' }).click();
    await expect(panel.getByRole('button', { name: 'Connect a channel' })).toBeVisible();

    await page.goto('/profile?section=notifications');
    await page.getByRole('button', { name: 'Link Discord' }).click();
    const code = page.locator('code.select-all');
    expect((await command('link', await code.innerText())).status()).toBe(200);
    await expect(page.getByText('Linked to asha.dev.')).toBeVisible();
    await expect(page.getByText('Private messages are off.')).toBeVisible();
    await page.getByRole('button', { name: 'Get private messages' }).click();
    await expect(page.getByText('You get your notifications as private messages.')).toBeVisible();
    expect(discord.seen.at(-1)!.path).toBe('/channels/850/messages');
    await expect(page.getByText('Discord messages to asha.dev')).toBeVisible();
    await page.setViewportSize({ width: 320, height: 700 });
    await noSideways(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByRole('region', { name: 'Notifications', exact: true }).screenshot({ path: 'test-results/screens/discord-messages.png' });
    await page.getByRole('button', { name: 'Stop private messages' }).click();
    await expect(page.getByText('Private messages are off.')).toBeVisible();
    await page.getByRole('button', { name: 'Unlink' }).click();
    await expect(page.getByRole('button', { name: 'Link Discord' })).toBeVisible();
  } finally {
    discord.close();
    await context.close();
  }
});

test('AI suggests tasks, drafts the write-up and asks practice questions, only when asked', async ({ browser, baseURL }) => {
  const answers: Record<string, unknown> = {
    tasks: { tasks: [{ title: 'Build the clinic triage screen', size: 'large', phase: 'build', reason: 'Named in the statement' }] },
    write_up: { inspiration: '[Why did you choose this?]', whatItDoes: 'It sorts patients by urgency.', howWeBuiltIt: 'With React.', challenges: '[What was hard?]', accomplishments: 'It works.', whatsNext: 'More clinics.' },
    questions: { questions: [{ question: 'Who would pay for this?', why: 'To see the need.', tip: 'Name one real user.' }] },
  };
  const groq = await standIn(apiPort(baseURL!) - 3, (_path, body) => ({ choices: [{ message: { content: JSON.stringify(answers[body.response_format.json_schema.name]) } }] }));
  const context = await browser.newContext({ storageState: listed.storageState });
  const page = await context.newPage();
  try {
    await page.goto(`/dashboard/hackathons/${listed.hackathons.find((h) => h.status === 'in_progress')!.id}`);
    await page.getByRole('tab', { name: 'Build' }).click();
    await page.getByRole('button', { name: 'Suggest or copy tasks' }).click();
    await expect(page.getByText('to Groq, an outside AI service')).toBeVisible();
    expect(groq.seen).toHaveLength(0);
    await page.getByRole('button', { name: 'Suggest with AI' }).click();
    await expect(page.getByText('Suggested by AI from your problem statement.')).toBeVisible();
    await page.setViewportSize({ width: 320, height: 700 });
    await noSideways(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByRole('region', { name: 'Tasks', exact: true }).screenshot({ path: 'test-results/screens/ai-tasks.png' });
    await page.getByRole('button', { name: 'Add 1 task' }).click();
    await expect(page.getByText('Build the clinic triage screen').first()).toBeVisible();

    await page.goto(`/projects/${listed.projectId}`);
    await page.getByRole('button', { name: 'Write-up' }).click();
    await page.getByRole('button', { name: 'Draft it with AI' }).click();
    await expect(page.getByLabel('Write-up', { exact: true })).toHaveValue(/It sorts patients by urgency\.[\s\S]*## Team/);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Practice' }).click();
    await page.getByRole('button', { name: 'Get questions' }).click();
    await expect(page.getByText('Who would pay for this?')).toBeVisible();
    await expect(page.getByText('Name one real user.')).toBeHidden();
    await page.getByText('Show the tip').click();
    await expect(page.getByText('Name one real user.')).toBeVisible();
    await page.screenshot({ path: 'test-results/screens/ai-questions.png' });
  } finally {
    groq.close();
    await context.close();
  }

  // A demo account is not offered any of it
  const demo = await browser.newContext({ storageState: viewer.storageState });
  const demoPage = await demo.newPage();
  await demoPage.goto(`/projects/${viewer.projectId}`);
  await demoPage.getByRole('button', { name: 'Write-up' }).click();
  await expect(demoPage.getByLabel('Write-up', { exact: true })).toBeVisible();
  await expect(demoPage.getByRole('button', { name: 'Draft it with AI' })).toBeHidden();
  await demo.close();
});
