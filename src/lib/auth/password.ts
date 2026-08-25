import { hash, verify } from '@node-rs/argon2';

export { PASSWORD_RULES } from './constants';

/**
 * Password hashing.
 *
 * Argon2id at the OWASP-recommended parameters. This is a native module and
 * therefore cannot run in the Edge runtime, which is why the Auth.js
 * configuration is split (see src/auth.config.ts).
 *
 * `algorithm` is deliberately left unset: Argon2id is this library's default,
 * and its `Algorithm` enum is a `const enum`, which cannot be imported under
 * `isolatedModules`. Hardcoding the numeric literal instead would be worse -
 * it would silently point at a different algorithm if the enum ever changed.
 */

const ARGON2_OPTIONS = {
  memoryCost: 19_456, // 19 MiB
  timeCost: 2,
  parallelism: 1,
} as const;

export async function hashPassword(plainText: string): Promise<string> {
  return hash(plainText, ARGON2_OPTIONS);
}

/**
 * Verify a password against a stored hash.
 *
 * Returns false rather than throwing on a malformed hash so that a corrupt
 * row behaves like a wrong password instead of leaking a 500 that reveals the
 * account exists.
 */
export async function verifyPassword(
  hashedPassword: string,
  plainText: string,
): Promise<boolean> {
  try {
    return await verify(hashedPassword, plainText, ARGON2_OPTIONS);
  } catch {
    return false;
  }
}

/**
 * Burn roughly the same CPU as a real verification.
 *
 * Called when no user matches the submitted email, so that response timing
 * does not tell an attacker which addresses are registered.
 */
export async function fakeVerifyPassword(): Promise<false> {
  await hash('timing-equalisation-placeholder', ARGON2_OPTIONS);
  return false;
}
