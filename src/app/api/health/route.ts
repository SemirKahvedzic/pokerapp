import { NextResponse } from 'next/server';

import { prisma } from '@/lib/db';
import { effectiveRealtimeMode } from '@/lib/realtime/subscriber';

/**
 * Liveness and readiness.
 *
 * Public and deliberately terse: enough to tell a deploy or an uptime check
 * whether the app can reach its database, and nothing that would help someone
 * fingerprint the instance. No versions, no hostnames, no error strings.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(): Promise<NextResponse> {
  const startedAt = Date.now();

  try {
    // Cheapest possible round trip that proves the pool can actually talk to
    // Postgres - a connection-less check would pass while the database is down.
    await prisma.$queryRaw`SELECT 1`;

    return NextResponse.json(
      {
        status: 'ok',
        database: 'up',
        realtime: effectiveRealtimeMode(),
        latencyMs: Date.now() - startedAt,
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    // Logged in full for the operator; the response says only that it failed.
    console.error('Health check failed', error);

    return NextResponse.json(
      { status: 'error', database: 'down' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
