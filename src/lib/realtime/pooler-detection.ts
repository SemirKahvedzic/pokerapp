/**
 * Detecting a transaction-mode pooler.
 *
 * `LISTEN` on a transaction-mode pooler is the single worst misconfiguration
 * this app has: the connection is accepted, the statement succeeds, and no
 * notification is ever delivered. Nothing errors. The room simply stops
 * updating for everyone, and the only symptom is silence.
 *
 * Neon documents this explicitly - its PgBouncer runs in transaction mode, so
 * LISTEN/NOTIFY needs the direct endpoint. Rather than trusting whoever set
 * the environment variables to have read that, we look at the URL and refuse
 * to pretend.
 *
 * Pure and dependency-free so it can be unit tested exhaustively.
 */

/** Why a URL was judged unusable for LISTEN, for the operator's benefit. */
export interface PoolerVerdict {
  readonly pooled: boolean;
  readonly reason: string | null;
}

export function inspectListenEndpoint(url: string): PoolerVerdict {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    // Unparseable: not our problem to diagnose here, and the connection
    // attempt will fail loudly on its own.
    return { pooled: false, reason: null };
  }

  const host = parsed.hostname.toLowerCase();

  // Neon: the pooled host carries a `-pooler` suffix on the endpoint id.
  if (host.includes('-pooler.') || host.endsWith('-pooler')) {
    return {
      pooled: true,
      reason:
        'the host carries a "-pooler" suffix, which on Neon is the ' +
        'transaction-mode pooler. Remove "-pooler" from the hostname to get ' +
        'the direct endpoint.',
    };
  }

  // Supabase: 6543 is the transaction pooler, 5432 is session mode.
  if (parsed.port === '6543') {
    return {
      pooled: true,
      reason:
        'port 6543 is the transaction-mode pooler (Supabase). Use port 5432 ' +
        'for a session-mode connection.',
    };
  }

  // PgBouncer conventionally advertises itself in the connection string.
  if (parsed.searchParams.get('pgbouncer') === 'true') {
    return {
      pooled: true,
      reason: 'the connection string sets pgbouncer=true.',
    };
  }

  return { pooled: false, reason: null };
}

export function looksLikeTransactionPooler(url: string): boolean {
  return inspectListenEndpoint(url).pooled;
}
