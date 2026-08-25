import { z } from 'zod';

/**
 * Validated environment access.
 *
 * Importing this module from client code is a build error by design: it reads
 * secrets. Anything the browser needs must go through `publicEnv` below, whose
 * values are inlined by Next.js at build time.
 */

const booleanFromString = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true');

const serverSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),

  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  /**
   * Session-mode connection. LISTEN/NOTIFY does not survive a transaction-mode
   * pooler, so the realtime subscriber always dials this URL rather than
   * DATABASE_URL. Falls back to DATABASE_URL for simple local setups.
   */
  DIRECT_DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }).optional(),

  AUTH_SECRET: z
    .string()
    .min(
      32,
      'AUTH_SECRET must be at least 32 characters; generate with `openssl rand -base64 32`',
    ),
  AUTH_URL: z.url().optional(),
  AUTH_TRUST_HOST: booleanFromString.default(true),

  AUTH_GITHUB_ID: z.string().optional(),
  AUTH_GITHUB_SECRET: z.string().optional(),
  AUTH_GOOGLE_ID: z.string().optional(),
  AUTH_GOOGLE_SECRET: z.string().optional(),

  /** Base64-encoded 32-byte AES-256-GCM key protecting third-party tokens. */
  ENCRYPTION_KEY: z.string().refine((value) => {
    try {
      return Buffer.from(value, 'base64').length === 32;
    } catch {
      return false;
    }
  }, 'ENCRYPTION_KEY must be a base64-encoded 32-byte key'),

  REALTIME_MODE: z.enum(['notify', 'poll']).default('notify'),
  REALTIME_STREAM_MAX_MS: z.coerce.number().int().positive().default(50_000),
  REALTIME_HEARTBEAT_MS: z.coerce.number().int().positive().default(15_000),
  REALTIME_POLL_MS: z.coerce.number().int().positive().default(2_000),

  UPSTASH_REDIS_REST_URL: z.string().optional(),
  UPSTASH_REDIS_REST_TOKEN: z.string().optional(),

  ALLOW_GUEST_ACCESS: booleanFromString.default(true),
});

export type ServerEnv = z.infer<typeof serverSchema>;

function loadServerEnv(): ServerEnv {
  // `next build` and static analysis tools run without a populated .env. They
  // never execute request code, so validation is skippable there but not at
  // runtime, where a missing secret must fail loudly instead of silently
  // degrading (e.g. an unset ENCRYPTION_KEY writing unreadable tokens).
  if (process.env['SKIP_ENV_VALIDATION'] === 'true') {
    return serverSchema.partial().parse(process.env) as ServerEnv;
  }

  const parsed = serverSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(
      `Invalid environment variables:\n${issues}\n\nCopy .env.example to .env and fill in the missing values.`,
    );
  }
  return parsed.data;
}

let cached: ServerEnv | undefined;

/** Lazily validated server environment. Throws on first access if invalid. */
export function env(): ServerEnv {
  cached ??= loadServerEnv();
  return cached;
}

/**
 * URL used for LISTEN/NOTIFY and other session-level work.
 * Falls back to the pooled URL when no direct URL is configured.
 */
export function directDatabaseUrl(): string {
  const config = env();
  return config.DIRECT_DATABASE_URL ?? config.DATABASE_URL;
}

/** Which OAuth providers are fully configured, and therefore rendered. */
export function enabledOAuthProviders(): ReadonlyArray<'github' | 'google'> {
  const config = env();
  const providers: Array<'github' | 'google'> = [];
  if (config.AUTH_GITHUB_ID && config.AUTH_GITHUB_SECRET) providers.push('github');
  if (config.AUTH_GOOGLE_ID && config.AUTH_GOOGLE_SECRET) providers.push('google');
  return providers;
}

/**
 * Client-visible configuration. These are inlined at build time, so they must
 * be referenced as full literal `process.env.NEXT_PUBLIC_*` expressions.
 */
export const publicEnv = {
  appUrl: process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000',
  demoMode: process.env.NEXT_PUBLIC_DEMO_MODE === 'true',
} as const;
