/**
 * Auth constants and pure helpers.
 *
 * This module exists so that validation schemas - which are shared with
 * browser forms - can reference the same rules the server enforces without
 * dragging in `@node-rs/argon2`, Prisma or `node:crypto`. Nothing here may
 * import anything server-only.
 */

export const PASSWORD_RULES = {
  minLength: 10,
  maxLength: 128,
} as const;

export const GUEST_NAME_RULES = {
  minLength: 2,
  maxLength: 40,
} as const;

/**
 * Session code alphabet, chosen to survive being read aloud in a stand-up:
 * no I/O (confusable with 1/0) and no digits 0 or 1.
 */
export const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export const CODE_DIGITS = '23456789';
export const CODE_LETTER_COUNT = 3;
export const CODE_DIGIT_COUNT = 3;

export const SESSION_CODE_PATTERN = /^[A-HJ-NP-Z]{3}-[2-9]{3}$/;

/**
 * Accept what a user actually types: lower case, missing hyphen, stray
 * spaces. Returns null when the input cannot be a session code at all.
 */
export function normalizeSessionCode(input: string): string | null {
  const cleaned = input.trim().toUpperCase().replace(/[\s-]/g, '');
  if (cleaned.length !== CODE_LETTER_COUNT + CODE_DIGIT_COUNT) return null;

  const candidate = `${cleaned.slice(0, CODE_LETTER_COUNT)}-${cleaned.slice(CODE_LETTER_COUNT)}`;
  return SESSION_CODE_PATTERN.test(candidate) ? candidate : null;
}

export function isValidSessionCode(input: string): boolean {
  return normalizeSessionCode(input) !== null;
}
