import { z } from 'zod';

/**
 * Validated environment access.
 *
 * Importing this module from client code is a build error by design: it reads
 * secrets. Anything the browser needs must go through `publicEnv` below, whose
 * values are inlined by Next.js at build time.
 *
 * Only variables the application actually reads appear here. Validating one we
 * never use just invents a way for a deploy to fail.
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
  AUTH_TRUST_HOST: booleanFromString.default(true),

  AUTH_GITHUB_ID: z.string().optional(),
  AUTH_GITHUB_SECRET: z.string().optional(),
  AUTH_GOOGLE_ID: z.string().optional(),
  AUTH_GOOGLE_SECRET: z.string().optional(),

  /**
   * AES-256-GCM key protecting third-party credentials at rest. Optional
   * because it is only needed to connect an issue tracker - the app should not
   * refuse to boot over a feature nobody is using. `encryptionKey()` below
   * validates it at the point of use instead.
   */
  ENCRYPTION_KEY: z.string().optional(),

  REALTIME_MODE: z.enum(['notify', 'poll']).default('notify'),
  REALTIME_STREAM_MAX_MS: z.coerce.number().int().positive().default(50_000),
  REALTIME_HEARTBEAT_MS: z.coerce.number().int().positive().default(15_000),
  REALTIME_POLL_MS: z.coerce.number().int().positive().default(2_000),

  UPSTASH_REDIS_REST_URL: z.string().optional(),
  UPSTASH_REDIS_REST_TOKEN: z.string().optional(),

  ALLOW_GUEST_ACCESS: booleanFromString.default(true),
});

export type ServerEnv = z.infer<typeof serverSchema>;

/**
 * Treat a blank variable as an absent one.
 *
 * Hosting dashboards make it easy to create a variable and leave its value
 * empty, and CI systems inject empty strings for unset secrets. Zod counts
 * `''` as present, so `.optional()` and `.default()` never apply: a blank
 * `REALTIME_POLL_MS` fails as "expected number to be >0" instead of quietly
 * taking its default, and a blank `AUTH_URL` fails as "Invalid URL".
 *
 * Deleting a variable and blanking it should mean the same thing.
 */
export function stripBlanks(
  source: Record<string, string | undefined>,
): Record<string, string | undefined> {
  const result: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(source)) {
    result[key] = typeof value === 'string' && value.trim() === '' ? undefined : value;
  }
  return result;
}

function loadServerEnv(): ServerEnv {
  const source = stripBlanks(process.env);

  // `next build` and static analysis tools run without a populated .env. They
  // never execute request code, so validation is skippable there but not at
  // runtime, where a missing secret must fail loudly instead of silently
  // degrading.
  if (process.env['SKIP_ENV_VALIDATION'] === 'true') {
    return serverSchema.partial().parse(source) as ServerEnv;
  }

  const parsed = serverSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(
      `Invalid environment variables:\n${issues}\n\n` +
        'Locally: copy .env.example to .env and fill in the missing values.\n' +
        'On a hosting platform only DATABASE_URL and AUTH_SECRET are required, ' +
        'plus DIRECT_DATABASE_URL for realtime. Everything else has a default - ' +
        'delete the variable rather than setting it to an empty value.',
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

/**
 * The encryption key, validated here rather than at startup.
 *
 * Called only when a third-party credential is actually being encrypted or
 * decrypted, so an instance that never connects a tracker needs no key - but
 * one that does cannot silently write tokens it will never read back.
 */
export function encryptionKey(): Buffer {
  const raw = env().ENCRYPTION_KEY;

  if (!raw) {
    throw new Error(
      'ENCRYPTION_KEY is not set. It is required to store third-party ' +
        'credentials such as a Jira API token. Generate one with ' +
        '`openssl rand -base64 32`.',
    );
  }

  const key = Buffer.from(raw, 'base64');
  if (key.length !== 32) {
    throw new Error(
      `ENCRYPTION_KEY must be a base64-encoded 32-byte key; got ${key.length} bytes.`,
    );
  }

  return key;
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
  demoMode: process.env.NEXT_PUBLIC_DEMO_MODE === 'true',
} as const;
