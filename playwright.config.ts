/*
 * Layout checks in the three browser engines (npm run test:screens). Starts its own copy of the dev servers on
 * spare ports with a separate database, so it never touches your data or a running `npm run dev`.
 * Needs a MongoDB: `npm run db`, or set E2E_MONGODB_URI. Browsers: `npx playwright install` once.
 */
import { defineConfig, devices } from '@playwright/test';
import { createPublicKey, generateKeyPairSync } from 'node:crypto';

// Another E2E_PORT gives a second run its own servers, database and output, so browsers can be tested side by side
const PORT = Number(process.env.E2E_PORT) || 5199;
const API_PORT = PORT - 1000;
const SUFFIX = PORT === 5199 ? '' : `_${PORT}`;
process.env.E2E_MONGODB_DB = `hackcrew_e2e${SUFFIX}`;

// The key the stand-in Discord in e2e/features.spec.ts signs commands with; test workers get the same one
process.env.E2E_DISCORD_KEY ??= generateKeyPairSync('ed25519').privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
const discordPublicKey = createPublicKey(process.env.E2E_DISCORD_KEY).export({ format: 'der', type: 'spki' }).subarray(-32).toString('hex');

export default defineConfig({
  testDir: 'e2e',
  globalSetup: './e2e/global-setup.ts',
  outputDir: `test-results/output${SUFFIX}`,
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
    // Answered by the API through Vite, so the tests start only once both are up
    url: `http://localhost:${PORT}/api/client-config`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      API_PORT: String(API_PORT),
      APP_URL: `http://localhost:${PORT}`,
      MONGODB_URI: process.env.E2E_MONGODB_URI || 'mongodb://127.0.0.1:27017',
      MONGODB_DB: process.env.E2E_MONGODB_DB,
      SESSION_SECRET: 'e2e-only-session-secret-not-for-real-use-0123456789',
      EMAIL_TRANSPORT: 'log',
      // Emails are only logged: without this, Firebase settings in .env.local would send real ones
      AUTH_EMAILS: 'own',
      REMINDER_INTERVAL_MINUTES: '0',
      // Every page at seven sizes in a few minutes is far more than a person does
      API_RATE_LIMIT_MAX: '5000',
      BLOB_READ_WRITE_TOKEN: '',
      SENTRY_DSN: '',
      // A stand-in GitHub that e2e/features.spec.ts starts; nothing reaches the real GitHub during tests
      GITHUB_API_URL: `http://127.0.0.1:${API_PORT - 1}`,
      GITHUB_TOKEN: '',
      // Stand-ins for Discord and Groq, started there too
      TELEGRAM_BOT_TOKEN: '',
      DISCORD_BOT_TOKEN: 'e2e-bot-token',
      DISCORD_PUBLIC_KEY: discordPublicKey,
      DISCORD_API_URL: `http://127.0.0.1:${API_PORT - 2}`,
      GROQ_API_KEY: 'e2e-groq-key',
      GROQ_API_URL: `http://127.0.0.1:${API_PORT - 3}`,
      // A stand-in Unstop, started in e2e/import.spec.ts
      UNSTOP_URL: `http://127.0.0.1:${API_PORT - 4}`,
      // The submission check opens links on a stand-in site that e2e/features.spec.ts starts
      LINK_CHECK_ALLOW_LOCAL: 'true',
    },
  },
});
