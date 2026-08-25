import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

import { config as loadEnv } from 'dotenv';

const require = createRequire(import.meta.url);

/**
 * Runs once before the integration suite.
 *
 * Pushes the current Prisma schema into the throwaway test database (the
 * `db-test` compose service, which keeps its data in tmpfs). `db push` rather
 * than `migrate deploy` so the suite tests the schema as written, and a
 * developer with pending migrations still gets a meaningful run.
 */
export default async function globalSetup(): Promise<void> {
  loadEnv({ quiet: true });

  const url = process.env['TEST_DATABASE_URL'];
  if (!url) {
    throw new Error(
      'TEST_DATABASE_URL is not set. Start the test database with `pnpm db:up` ' +
        'and copy .env.example to .env.',
    );
  }

  // Invoke Prisma's JS entrypoint with the current Node binary rather than
  // the `prisma` shim. Node refuses to spawn a .cmd without a shell on
  // Windows, and going through the shim buys nothing here.
  const prismaCli = require.resolve('prisma/build/index.js');

  execFileSync(
    process.execPath,
    // --url overrides prisma.config.ts, so the suite can never be pointed at
    // the development database by a stray environment variable.
    //
    // Deliberately NOT --force-reset: the `db-test` container keeps its data
    // in tmpfs and every test truncates, so a destructive reset would buy
    // nothing and would make this command dangerous if the URL were ever
    // mispointed.
    [prismaCli, 'db', 'push', '--url', url],
    {
      stdio: 'inherit',
      env: { ...process.env, DATABASE_URL: url, DIRECT_DATABASE_URL: url },
    },
  );
}
