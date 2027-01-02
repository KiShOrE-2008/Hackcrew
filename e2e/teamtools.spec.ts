/* The last-day clock, "I'm stuck", the judging checklist, a chat message turned into a task, and reusing a team */
import { expect, test } from '@playwright/test';

test('team tools work on a hackathon page', async ({ page }) => {
  expect((await page.request.post('/api/auth/demo')).status()).toBe(201);
  const { hackathons } = await (await page.request.get('/api/hackathons')).json();
  const h = hackathons.find((x: { tasks: { completed: boolean }[] }) => x.tasks.some((t) => !t.completed));
  const task = h.tasks.find((t: { completed: boolean }) => !t.completed);
  const soon = new Date(Date.now() + 2 * 3_600_000).toISOString();
  expect((await page.request.put(`/api/hackathons/${h.id}`, { data: { ...h, status: 'in_progress', submissionDeadline: soon } })).status()).toBe(200);

  await page.goto('/dashboard');
  await expect(page.getByRole('timer', { name: `Time left for ${h.title}` })).toHaveText(/^0[12]:\d\d:\d\d$/);
  await page.goto(`/dashboard/hackathons/${h.id}`);
  await expect(page.getByRole('timer', { name: `Time left for ${h.title}` })).toBeVisible();

  await page.getByRole('tab', { name: 'Build' }).click();
  const stuck = page.getByRole('button', { name: `I'm stuck: ${task.title}`, exact: true });
  await stuck.click();
  await expect(stuck).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('tab', { name: 'Submit' }).click();
  await page.getByRole('button', { name: 'Start with the usual five' }).click();
  await page.getByRole('checkbox', { name: 'Innovation' }).check();
  await expect(page.getByText('1 of 5 covered')).toBeVisible();

  await page.getByRole('button', { name: 'Chat' }).click();
  await page.getByLabel('Message', { exact: true }).fill('Charge the demo laptop');
  await page.getByRole('button', { name: 'Send' }).click();
  await page.getByRole('button', { name: 'Make a task from: Charge the demo laptop' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Added to tasks' })).toBeVisible();
  await page.getByRole('button', { name: 'Close the chat' }).click();
  await page.getByRole('tab', { name: 'Build' }).click();
  await expect(page.getByRole('button', { name: "I'm stuck: Charge the demo laptop" })).toBeAttached();

  await page.reload();
  await expect(page.getByText('1 of 5 covered')).toBeVisible();
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `test-results/screens/teamtools-${width}.png`, fullPage: true });
  }
});
