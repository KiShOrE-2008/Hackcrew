/*
 * Every page at phone, tablet, laptop and desktop sizes: nothing may scroll the page sideways or stick out of
 * the screen, and on touch screens controls must be big enough to tap. Screenshots go to test-results/screens.
 */
import { expect, test, type Browser, type BrowserContextOptions, type Page } from '@playwright/test';

const SIZES = [
  { name: 'phone-320', width: 320, height: 640, touch: true },
  { name: 'phone-390', width: 390, height: 844, touch: true },
  { name: 'tablet-768', width: 768, height: 1024, touch: true },
  { name: 'laptop-1024', width: 1024, height: 768, touch: false },
  { name: 'desktop-1440', width: 1440, height: 900, touch: false },
  // Large monitors, where the whole design scales up
  { name: 'wide-1920', width: 1920, height: 1080, touch: false },
  { name: 'wide-2560', width: 2560, height: 1440, touch: false },
];

interface Demo {
  storageState: BrowserContextOptions['storageState'];
  hackathonId: string;
  projectId: string;
}

let demo: Demo;

// One demo account per browser engine, with sample hackathons and a sample project
test.beforeAll(async ({ playwright, baseURL }) => {
  const api = await playwright.request.newContext({ baseURL });
  expect((await api.post('/api/auth/demo')).status()).toBe(201);
  const { hackathons } = await (await api.get('/api/hackathons')).json();
  const { projects } = await (await api.get('/api/projects')).json();
  demo = { storageState: await api.storageState(), hackathonId: hackathons[0].id, projectId: projects[0].id };
  await api.dispose();
});

const pages = () => [
  { name: 'dashboard', path: '/dashboard' },
  { name: 'hackathon', path: `/dashboard/hackathons/${demo.hackathonId}` },
  { name: 'projects', path: '/projects' },
  { name: 'project', path: `/projects/${demo.projectId}` },
  { name: 'tasks', path: '/tasks' },
  { name: 'stats', path: '/stats' },
  { name: 'friends', path: '/friends' },
  { name: 'discover', path: '/discover' },
  { name: 'profile', path: '/profile' },
];

async function openContext(browser: Browser, size: (typeof SIZES)[number], signedIn = true) {
  return browser.newContext({
    viewport: { width: size.width, height: size.height },
    hasTouch: size.touch,
    storageState: signedIn ? demo.storageState : undefined,
  });
}

/** Everything that sticks out past the edges of the screen, apart from things inside their own scroll area */
function findLayoutProblems(page: Page) {
  return page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const problems: string[] = [];
    const overflow = document.documentElement.scrollWidth - vw;
    if (overflow > 0) problems.push(`the page scrolls sideways by ${overflow}px`);
    const insideScroller = (el: Element) => {
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(p).overflowX)) return true;
      }
      return false;
    };
    for (const el of document.body.querySelectorAll('*')) {
      const box = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      if (box.width === 0 || box.height === 0 || style.visibility === 'hidden' || style.position === 'fixed') continue;
      if ((box.right > vw + 1 || box.left < -1) && !insideScroller(el)) {
        problems.push(`<${el.tagName.toLowerCase()} class="${String(el.className).slice(0, 60)}"> reaches ${Math.round(box.left)}..${Math.round(box.right)}px`);
      }
      if (problems.length > 8) break;
    }
    return problems;
  });
}

/** On touch screens: buttons, chips, fields and icon buttons at least 40px; nothing tappable under 16px */
function findSmallTargets(page: Page) {
  return page.evaluate(() => {
    if (!matchMedia('(pointer: coarse)').matches) return null;
    const small: string[] = [];
    const controls = document.querySelectorAll<HTMLElement>(
      'a, button, select, textarea, input:not([type=checkbox], [type=radio], [type=hidden]), [role=button]'
    );
    for (const el of controls) {
      const box = el.getBoundingClientRect();
      if (box.width < 2 || box.height < 2 || getComputedStyle(el).visibility === 'hidden') continue;
      if (el.closest('[aria-hidden=true]')) continue;
      // An invisible ::after around small toggles (.tap-area) counts as part of the target
      const after = getComputedStyle(el, '::after');
      const grow = after.content !== 'none' && after.position === 'absolute' ? -2 * parseFloat(after.top || '0') : 0;
      const w = box.width + grow;
      const h = box.height + grow;
      const label = (el.getAttribute('aria-label') || el.textContent || el.tagName).trim().slice(0, 40);
      const isControl = el.matches('.btn, .icon-btn, .tap, .field, select') || !el.textContent?.trim();
      if (isControl ? h < 40 || w < 40 : h < 16 || w < 16) small.push(`"${label}" ${Math.round(w)}x${Math.round(h)}`);
    }
    return small;
  });
}

for (const size of SIZES) {
  test(`pages fit at ${size.name}`, async ({ browser, browserName }) => {
    const context = await openContext(browser, size);
    const page = await context.newPage();
    const failures: string[] = [];
    for (const p of pages()) {
      await page.goto(p.path);
      await page.waitForLoadState('networkidle');
      await expect(page.getByText('Too many requests')).toHaveCount(0);
      const problems = await findLayoutProblems(page);
      if (problems.length) failures.push(`${p.name}: ${problems.join('; ')}`);
      const small = await findSmallTargets(page);
      if (small?.length) failures.push(`${p.name}: small tap targets ${small.join(', ')}`);
      await page.screenshot({ path: `test-results/screens/${browserName}/${size.name}-${p.name}.png`, fullPage: true });
    }
    await context.close();
    expect(failures, failures.join('\n')).toEqual([]);
  });
}

test('the sign-in page fits on a phone', async ({ browser, browserName }) => {
  const context = await openContext(browser, SIZES[0], false);
  const page = await context.newPage();
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  expect(await findLayoutProblems(page)).toEqual([]);
  await page.screenshot({ path: `test-results/screens/${browserName}/phone-320-login.png`, fullPage: true });
  await context.close();
});

test('the project board shows one column at a time on a phone', async ({ browser }) => {
  const context = await openContext(browser, SIZES[1]);
  const page = await context.newPage();
  await page.goto(`/projects/${demo.projectId}`);
  const tabs = page.getByRole('group', { name: 'Board columns' });
  await expect(tabs).toBeVisible();
  const columnLeft = (id: string) =>
    page.evaluate((col) => {
      const el = document.querySelector<HTMLElement>(`[data-column="${col}"]`)!;
      const scroller = el.parentElement!.parentElement!;
      return Math.round(el.getBoundingClientRect().left - scroller.getBoundingClientRect().left);
    }, id);

  // A tab brings its column to the start of the board
  await tabs.getByRole('button', { name: /^In progress/ }).click();
  await expect.poll(() => columnLeft('in_progress')).toBe(16);
  await expect(tabs.getByRole('button', { name: /^In progress/ })).toHaveAttribute('aria-current', 'true');

  // Swiping the board moves the highlighted tab along with it
  await page.evaluate(() => {
    const first = document.querySelector<HTMLElement>('[data-column]')!;
    first.parentElement!.parentElement!.scrollTo({ left: 0 });
  });
  await expect(tabs.getByRole('button', { name: /^Backlog/ })).toHaveAttribute('aria-current', 'true');

  // Tablets and larger show the columns side by side, without tabs
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(tabs).toBeHidden();
  await context.close();
});

test.describe('home page', () => {
  for (const size of SIZES) {
    test(`fits at ${size.name}`, async ({ browser, browserName }) => {
      // Reduced motion shows every section in its final state, so the full-page screenshot is complete
      const context = await browser.newContext({
        viewport: { width: size.width, height: size.height },
        hasTouch: size.touch,
        reducedMotion: 'reduce',
      });
      const page = await context.newPage();
      await page.goto('/');
      await expect(page.getByRole('heading', { level: 1 })).toContainText('one timeline');
      expect(await findLayoutProblems(page)).toEqual([]);
      expect((await findSmallTargets(page)) ?? []).toEqual([]);
      const hidden = await page.locator('[data-reveal]').evaluateAll((els) => els.filter((el) => getComputedStyle(el).opacity !== '1').length);
      expect(hidden, 'sections still hidden with reduced motion').toBe(0);
      await page.screenshot({ path: `test-results/screens/${browserName}/${size.name}-home.png`, fullPage: true });
      await context.close();
    });
  }

  test('sections appear as they scroll into view', async ({ page }) => {
    await page.goto('/');
    const lastSection = page.locator('[data-reveal]').last();
    await expect(lastSection).not.toHaveClass(/is-visible/);
    await lastSection.scrollIntoViewIfNeeded();
    await expect(lastSection).toHaveClass(/is-visible/);
  });

  test('signed-in visitors go straight to their hackathons', async ({ browser }) => {
    const context = await browser.newContext({ storageState: demo.storageState });
    const page = await context.newPage();
    await page.goto('/');
    await expect(page).toHaveURL(/\/dashboard$/);
    await context.close();
  });

  test('the demo button opens a demo account', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Try the demo, no account needed' }).first().click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByText('You are using a demo account.')).toBeVisible();
  });
});

test('a long name, username and email stay inside the profile card', async ({ browser, playwright, baseURL }) => {
  const api = await playwright.request.newContext({ baseURL });
  const id = Date.now().toString(36);
  const email = `a-rather-long-address-without-a-break-anywhere-${id}@university-of-somewhere.example.test`;
  const made = await api.post('/api/auth/signup', { data: { name: 'Sowmiya Ramesh Venkataramanan The Twenty-Ninth', email, password: 'tall-lamp-river-7' } });
  expect(made.status()).toBe(201);
  const page = await (await browser.newContext({ storageState: await api.storageState() })).newPage();
  for (const width of [320, 768, 1024, 1366]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/profile');
    const card = page.getByRole('region', { name: 'Your profile' });
    await expect(card.getByText(email)).toBeVisible();
    const outside = await card.evaluate((el) => {
      const right = el.getBoundingClientRect().right;
      return [...el.querySelectorAll('*')].filter((c) => c.getBoundingClientRect().right > right).map((c) => c.textContent);
    });
    expect(outside, `at ${width}px`).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `at ${width}px`).toBeLessThanOrEqual(0);
    await card.screenshot({ path: `test-results/screens/profile-card-${width}.png` });
  }
  await page.context().close();
  await api.dispose();
});

for (const size of [SIZES[0], SIZES[1], { name: 'phone-sideways', width: 844, height: 390, touch: true }, SIZES[4]]) {
  test(`the hackathon forms fit at ${size.name}, with their buttons always in view`, async ({ browser }) => {
    const context = await openContext(browser, size);
    const page = await context.newPage();
    const check = async (name: string, button: string) => {
      const dialog = page.getByRole('dialog');
      await expect(dialog.getByRole('button', { name: button })).toBeInViewport({ ratio: 1 });
      await expect(dialog.getByRole('button', { name: 'Close', exact: true })).toBeInViewport({ ratio: 1 });
      await page.waitForTimeout(400); // the opening animation
      expect(await findLayoutProblems(page)).toEqual([]);
      if (size.touch) expect((await findSmallTargets(page)) ?? []).toEqual([]);
      await page.screenshot({ path: `test-results/screens/form-${name}-${size.name}.png` });
    };
    await page.goto('/dashboard');
    await page.getByRole('button', { name: 'Add hackathon' }).first().click();
    await check('add', 'Add hackathon');
    await page.getByRole('button', { name: 'Add more details' }).click();
    await check('add-more', 'Add hackathon');
    await page.goto(`/dashboard/hackathons/${demo.hackathonId}`);
    await page.getByRole('button', { name: 'Edit details' }).click();
    for (const tab of ['Basics', 'Dates', 'Problem statement']) {
      await page.getByRole('tab', { name: tab }).click();
      await check(`edit-${tab.split(' ')[0].toLowerCase()}`, 'Save changes');
    }
    await context.close();
  });
}
