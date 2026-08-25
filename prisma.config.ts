import 'dotenv/config';
import { defineConfig } from 'prisma/config';

/**
 * Prisma CLI configuration.
 *
 * Migrations and introspection must run over a DIRECT (session-mode)
 * connection. A transaction-mode pooler cannot run the advisory locks and
 * DDL that `prisma migrate` depends on, so DIRECT_DATABASE_URL is preferred
 * here and DATABASE_URL is only the fallback for simple local setups where
 * the two are the same.
 */
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    url: process.env['DIRECT_DATABASE_URL'] ?? process.env['DATABASE_URL'],
  },
});
