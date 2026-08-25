import { config as loadEnv } from 'dotenv';
import { beforeEach } from 'vitest';

loadEnv({ quiet: true });

/**
 * Point the application's Prisma client at the test database.
 *
 * This must happen before anything imports `src/lib/env`, which caches the
 * parsed environment on first access - hence a setup file rather than an
 * import inside the tests.
 */
const testUrl = process.env['TEST_DATABASE_URL'];
if (!testUrl) {
  throw new Error('TEST_DATABASE_URL is not set; see .env.example');
}

process.env['DATABASE_URL'] = testUrl;
process.env['DIRECT_DATABASE_URL'] = testUrl;
// The realtime subscriber would otherwise hold an open LISTEN connection and
// stop the test process from exiting.
process.env['REALTIME_MODE'] = 'poll';
// NODE_ENV is typed read-only by @types/node; Vitest already sets it to
// 'test', so this only asserts the expectation rather than changing it.
if (process.env.NODE_ENV !== 'test') {
  throw new Error(
    `Integration tests must run with NODE_ENV=test, got ${process.env.NODE_ENV}`,
  );
}

const { prisma } = await import('@/lib/db');
const { resetInMemoryRateLimits } = await import('@/lib/api/rate-limit');

/**
 * Every test starts from an empty database. TRUNCATE ... CASCADE is far
 * quicker than deleting per table and cannot trip over foreign keys.
 */
beforeEach(async () => {
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE
      "votes",
      "vote_rounds",
      "stories",
      "session_events",
      "session_participants",
      "session_results",
      "planning_sessions",
      "team_members",
      "teams",
      "notifications",
      "audit_logs",
      "integrations",
      "accounts",
      "auth_sessions",
      "app_settings",
      "users"
    RESTART IDENTITY CASCADE
  `);

  resetInMemoryRateLimits();
});
