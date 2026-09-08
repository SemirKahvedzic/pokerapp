import { env } from '../env';

/**
 * Fixed-window rate limiting.
 *
 * Defaults to an in-process counter, which is correct for a single instance
 * and is what local development and the test suite use. When Upstash
 * credentials are present the counter moves to Redis so limits hold across
 * serverless instances - the case that matters on Vercel, where every request
 * may land on a different worker and an in-memory limit would be no limit at
 * all.
 */

export interface RateLimitRule {
  readonly limit: number;
  readonly windowSeconds: number;
}

export const RATE_LIMITS = {
  /** Credential stuffing is the threat here, so this is deliberately tight. */
  login: { limit: 10, windowSeconds: 300 },
  /**
   * Registration is keyed by IP (there is no account yet), and a whole team
   * signing up on their first day arrives from one office NAT. Tight enough
   * to stop scripted account creation, loose enough not to lock out a real
   * onboarding session.
   */
  register: { limit: 20, windowSeconds: 3600 },
  joinSession: { limit: 20, windowSeconds: 300 },
  /** Generous: changing your mind repeatedly before a reveal is normal. */
  vote: { limit: 120, windowSeconds: 60 },
  mutation: { limit: 240, windowSeconds: 60 },
  heartbeat: { limit: 120, windowSeconds: 60 },
  /**
   * Loose enough that a room celebrating a consensus is not throttled, tight
   * enough that one person cannot fill everybody's screen with emoji.
   */
  reaction: { limit: 60, windowSeconds: 60 },
  export: { limit: 10, windowSeconds: 60 },
  integration: { limit: 60, windowSeconds: 60 },
} as const satisfies Record<string, RateLimitRule>;

export interface RateLimitResult {
  readonly allowed: boolean;
  readonly remaining: number;
  readonly retryAfterSeconds: number;
}

interface Window {
  count: number;
  resetAtMs: number;
}

const memoryWindows = new Map<string, Window>();
let lastSweepMs = 0;
const SWEEP_INTERVAL_MS = 60_000;

/** Drop expired windows so the map cannot grow without bound. */
function sweep(nowMs: number): void {
  if (nowMs - lastSweepMs < SWEEP_INTERVAL_MS) return;
  lastSweepMs = nowMs;
  for (const [key, window] of memoryWindows) {
    if (window.resetAtMs <= nowMs) memoryWindows.delete(key);
  }
}

function consumeInMemory(key: string, rule: RateLimitRule): RateLimitResult {
  const nowMs = Date.now();
  sweep(nowMs);

  const existing = memoryWindows.get(key);
  if (!existing || existing.resetAtMs <= nowMs) {
    memoryWindows.set(key, {
      count: 1,
      resetAtMs: nowMs + rule.windowSeconds * 1000,
    });
    return { allowed: true, remaining: rule.limit - 1, retryAfterSeconds: 0 };
  }

  existing.count += 1;
  if (existing.count > rule.limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAtMs - nowMs) / 1000)),
    };
  }

  return {
    allowed: true,
    remaining: rule.limit - existing.count,
    retryAfterSeconds: 0,
  };
}

/**
 * Upstash Redis via its REST API - no extra dependency, and it works from
 * serverless runtimes that cannot hold a TCP connection.
 */
async function consumeInRedis(
  key: string,
  rule: RateLimitRule,
  restUrl: string,
  token: string,
): Promise<RateLimitResult> {
  const namespacedKey = `ratelimit:${key}`;

  const response = await fetch(`${restUrl}/pipeline`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify([
      ['INCR', namespacedKey],
      // Only the first request in a window sets the TTL.
      ['EXPIRE', namespacedKey, String(rule.windowSeconds), 'NX'],
      ['TTL', namespacedKey],
    ]),
    cache: 'no-store',
  });

  if (!response.ok) {
    throw new Error(`Upstash responded ${response.status}`);
  }

  const results = (await response.json()) as Array<{ result: number }>;
  const count = results[0]?.result ?? 0;
  const ttl = results[2]?.result ?? rule.windowSeconds;

  if (count > rule.limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, ttl),
    };
  }

  return { allowed: true, remaining: rule.limit - count, retryAfterSeconds: 0 };
}

export async function consumeRateLimit(
  key: string,
  rule: RateLimitRule,
): Promise<RateLimitResult> {
  const config = env();
  const restUrl = config.UPSTASH_REDIS_REST_URL;
  const token = config.UPSTASH_REDIS_REST_TOKEN;

  if (restUrl && token) {
    try {
      return await consumeInRedis(key, rule, restUrl, token);
    } catch (error) {
      // A rate limiter outage must not take the whole app down; fall back to
      // the local counter and make the degradation visible in the logs.
      console.error('Rate limiter unavailable, falling back to in-memory', error);
    }
  }

  return consumeInMemory(key, rule);
}

/** Exposed for tests, which need a clean limiter between cases. */
export function resetInMemoryRateLimits(): void {
  memoryWindows.clear();
  lastSweepMs = 0;
}
