/*
 * Layout checks in the three browser engines (npm run test:screens). Starts its own copy of the dev servers on
 * spare ports with a separate database, so it never touches your data or a running `npm run dev`.
 * Needs a MongoDB: `npm run db`, or set E2E_MONGODB_URI. Browsers: `npx playwright install` once.
 */
import { defineConfig, devices } from '@playwright/test';

const PORT = 5199;
const API_PORT = 4199;

export default defineConfig({
  testDir: 'e2e',
  globalSetup: './e2e/global-setup.ts',
  outputDir: 'test-results/output',
  timeout: 120_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  // One browser engine at a time keeps the dev server and the rate limits comfortable
  workers: 1,
  reporter: [['list']],
  use: { baseURL: `http://localhost:${PORT}` },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
  webServer: {
    command: `npx concurrently -k -n server,client "npm run dev -w server" "npm run dev -w client -- --port ${PORT} --strictPort"`,
    url: `http://localhost:${PORT}/login`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      API_PORT: String(API_PORT),
      APP_URL: `http://localhost:${PORT}`,
      MONGODB_URI: process.env.E2E_MONGODB_URI || 'mongodb://127.0.0.1:27017',
      MONGODB_DB: 'hackcrew_e2e',
      SESSION_SECRET: 'e2e-only-session-secret-not-for-real-use-0123456789',
      EMAIL_TRANSPORT: 'log',
      REMINDER_INTERVAL_MINUTES: '0',
      // Every page at seven sizes in a few minutes is far more than a person does
      API_RATE_LIMIT_MAX: '5000',
    },
  },
});
