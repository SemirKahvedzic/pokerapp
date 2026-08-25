import { defineConfig, devices } from '@playwright/test';
import { config as loadEnv } from 'dotenv';

loadEnv({ quiet: true });

/**
 * End-to-end configuration.
 *
 * Runs against a production build on its own port, so a `pnpm dev` server can
 * stay running while the suite executes and so the code under test is the
 * code that would ship (compiled, minified, real middleware).
 *
 * The suite talks to the development database and creates uniquely named
 * records each run, so repeated runs never collide. `pnpm db:reset &&
 * pnpm db:seed` clears anything it leaves behind.
 */
const PORT = Number(process.env['E2E_PORT'] ?? 3100);
const baseURL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: './tests/e2e',
  // The planning flow is inherently sequential and shares one database.
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  reporter: process.env['CI'] ? [['github'], ['html', { open: 'never' }]] : [['list']],
  timeout: 60_000,
  expect: { timeout: 10_000 },

  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },

  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],

  webServer: {
    command: `pnpm build && pnpm exec next start --port ${PORT}`,
    url: baseURL,
    /**
     * Never reuse a running server. Two things go wrong when we do: the run
     * silently tests a stale build from a previous run, and the in-memory
     * rate limiter carries its counters over, so a few repeated runs start
     * returning 429 from the registration endpoint.
     */
    reuseExistingServer: false,
    timeout: 300_000,
    stdout: 'pipe',
    stderr: 'pipe',
    env: {
      ...process.env,
      NEXT_PUBLIC_APP_URL: baseURL,
      AUTH_URL: baseURL,
      AUTH_TRUST_HOST: 'true',
    },
  },
});
