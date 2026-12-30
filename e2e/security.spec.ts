/*
 * The Security section of the profile: sign-in methods, the password (changing it, or setting a first one),
 * signing out, and that links to the old "account" section still land here.
 */
import { expect, test, type Page } from '@playwright/test';
import { MongoClient, ObjectId } from 'mongodb';

const noSideways = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

test('security holds sign-in and password, and a Google account can set a password', async ({ page }) => {
  expect((await page.request.post('/api/auth/demo')).status()).toBe(201);
  const { user } = await (await page.request.get('/api/auth/me')).json();
  await page.goto('/profile?section=security');
  await expect(page.getByText('Demo accounts have no password')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Password' })).toHaveCount(0);

  // Turned into an account that only signs in with Google
  const client = await MongoClient.connect(process.env.E2E_MONGODB_URI || 'mongodb://127.0.0.1:27017');
  const users = client.db(process.env.E2E_MONGODB_DB).collection('users');
  const _id = new ObjectId(user.id as string);
  try {
    await users.updateOne(
      { _id },
      { $set: { isDemo: false, emailVerified: true, googleId: `e2e-${user.id}`, email: `e2e-${user.id}@example.com` }, $unset: { expiresAt: '', passwordHash: '' } }
    );

    // Every signed-in page asks for the password first
    await page.goto('/tasks');
    await expect(page).toHaveURL(/\/set-password\?next=%2Ftasks$/);
    await noSideways(page);
    await page.getByLabel('New password', { exact: true }).fill('e2e-first-password-1');
    await page.getByLabel('Confirm password', { exact: true }).fill('e2e-first-password-2');
    await page.getByRole('button', { name: 'Show new password' }).click();
    await expect(page.getByLabel('New password', { exact: true })).toHaveAttribute('type', 'text');
    await page.getByRole('button', { name: 'Set password' }).click();
    await expect(page.getByRole('alert')).toContainText('do not match');
    await page.getByLabel('Confirm password', { exact: true }).fill('e2e-first-password-1');
    // The demo sign-in above is moments old, so the first password needs nothing else
    await page.getByRole('button', { name: 'Set password' }).click();
    await expect(page).toHaveURL(/\/tasks$/);
    await page.goto('/profile?section=security');
    await expect(page.getByLabel('Current password', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Confirm password', { exact: true })).toBeVisible();
    await page.goto('/profile?section=account');
    for (const name of ['Sign-in methods', 'Password', 'Devices']) await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Security' })).toHaveAttribute('aria-current', 'page');
    for (const width of [320, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await noSideways(page);
      await page.screenshot({ path: `test-results/screens/security-${width}.png`, fullPage: true });
    }
    expect((await users.findOne({ _id }))!.passwordHash).toBeTruthy();

    await expect(page.getByRole('list', { name: 'Signed-in devices' }).getByText('This device')).toBeVisible();
    await page.getByLabel('New email address').fill(`moved-${user.id}@example.com`);
    await page.getByRole('textbox', { name: 'Password', exact: true }).fill('e2e-first-password-1');
    await page.getByRole('button', { name: 'Change email' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Open the link' })).toBeVisible();
    for (const width of [320, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await noSideways(page);
      await page.screenshot({ path: `test-results/screens/security-set-${width}.png`, fullPage: true });
    }

    await page.getByRole('button', { name: 'App and data' }).click();
    await expect(page.getByRole('heading', { name: 'Your data' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Password', exact: true })).toHaveCount(0);
  } finally {
    await users.deleteOne({ _id });
    await client.close();
  }
});
