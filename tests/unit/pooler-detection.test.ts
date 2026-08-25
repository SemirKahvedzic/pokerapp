import { describe, expect, it } from 'vitest';

import {
  inspectListenEndpoint,
  looksLikeTransactionPooler,
} from '@/lib/realtime/pooler-detection';

/**
 * `LISTEN` on a transaction-mode pooler is accepted and then delivers nothing.
 * There is no error to catch, so the only defence is recognising the endpoint
 * before we trust it. These are the shapes real providers hand out.
 */

describe('Neon', () => {
  // Neon's docs are explicit: its PgBouncer runs in transaction mode, so
  // LISTEN/NOTIFY requires the direct endpoint.
  const pooled =
    'postgresql://dbuser:pw@ep-example-endpoint-12345678-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require';
  const direct =
    'postgresql://dbuser:pw@ep-example-endpoint-12345678.eu-central-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require';

  it('recognises the pooled endpoint by its -pooler suffix', () => {
    const verdict = inspectListenEndpoint(pooled);
    expect(verdict.pooled).toBe(true);
    expect(verdict.reason).toMatch(/-pooler/);
  });

  it('accepts the direct endpoint', () => {
    expect(looksLikeTransactionPooler(direct)).toBe(false);
  });

  it('distinguishes the two by exactly one substring', () => {
    // The whole trap: the strings differ only by "-pooler", and getting it
    // wrong produces silence rather than an error.
    expect(pooled.replace('-pooler', '')).toBe(direct);
  });
});

describe('Supabase', () => {
  it('treats port 6543 as the transaction pooler', () => {
    const verdict = inspectListenEndpoint(
      'postgresql://postgres:pw@db.abcdefgh.supabase.co:6543/postgres',
    );
    expect(verdict.pooled).toBe(true);
    expect(verdict.reason).toMatch(/6543/);
  });

  it('accepts port 5432, which is session mode', () => {
    expect(
      looksLikeTransactionPooler(
        'postgresql://postgres:pw@db.abcdefgh.supabase.co:5432/postgres',
      ),
    ).toBe(false);
  });
});

describe('PgBouncer', () => {
  it('honours the pgbouncer=true hint some providers add', () => {
    expect(
      looksLikeTransactionPooler('postgresql://u:p@host:5432/db?pgbouncer=true'),
    ).toBe(true);
  });

  it('does not flag pgbouncer=false', () => {
    expect(
      looksLikeTransactionPooler('postgresql://u:p@host:5432/db?pgbouncer=false'),
    ).toBe(false);
  });
});

describe('ordinary connections', () => {
  it('accepts a plain local database', () => {
    expect(
      looksLikeTransactionPooler(
        'postgresql://poker:poker@localhost:5432/planning_poker?schema=public',
      ),
    ).toBe(false);
  });

  it('does not flag a host that merely contains the word pool', () => {
    // "-pooler." is the marker, not "pool" anywhere in the name.
    expect(
      looksLikeTransactionPooler('postgresql://u:p@liverpool.example.com:5432/db'),
    ).toBe(false);
    expect(looksLikeTransactionPooler('postgresql://u:p@poolside.db.internal/db')).toBe(
      false,
    );
  });

  it('stays quiet on an unparseable URL rather than guessing', () => {
    // The connection attempt itself will fail loudly; no need to invent a
    // diagnosis here.
    const verdict = inspectListenEndpoint('not a url at all');
    expect(verdict.pooled).toBe(false);
    expect(verdict.reason).toBeNull();
  });
});
