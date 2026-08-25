import { PrismaPg } from '@prisma/adapter-pg';

import { PrismaClient } from '@/generated/prisma/client';

import { env } from './env';

/**
 * Prisma client singleton.
 *
 * Prisma 7 runs through a driver adapter rather than a bundled query engine,
 * so the `pg` pool is ours to configure. In development the instance is cached
 * on `globalThis` because Next.js hot reload re-evaluates modules on every
 * edit, which would otherwise open a new pool per save until Postgres refuses
 * connections.
 */
function createPrismaClient(): PrismaClient {
  const adapter = new PrismaPg({ connectionString: env().DATABASE_URL });

  return new PrismaClient({
    adapter,
    log:
      env().NODE_ENV === 'development'
        ? [
            { emit: 'stdout', level: 'warn' },
            { emit: 'stdout', level: 'error' },
          ]
        : [{ emit: 'stdout', level: 'error' }],
  });
}

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const prisma: PrismaClient = globalForPrisma.prisma ?? createPrismaClient();

if (env().NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}

/**
 * The transaction handle type. Services accept this so they can be composed
 * inside a caller's transaction instead of opening a nested one.
 */
export type PrismaTransaction = Parameters<
  Parameters<PrismaClient['$transaction']>[0]
>[0];
