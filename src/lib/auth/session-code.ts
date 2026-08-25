import { randomInt } from 'node:crypto';

import {
  CODE_DIGIT_COUNT,
  CODE_DIGITS,
  CODE_LETTER_COUNT,
  CODE_LETTERS,
} from './constants';

export {
  isValidSessionCode,
  normalizeSessionCode,
  SESSION_CODE_PATTERN,
} from './constants';

/**
 * Generate a join code (server only - uses `node:crypto`).
 *
 * Crypto randomness rather than Math.random: for a password-protected
 * session the code is half of the access control, and guessable codes would
 * undermine it.
 */
export function generateSessionCode(): string {
  let letters = '';
  for (let index = 0; index < CODE_LETTER_COUNT; index += 1) {
    letters += CODE_LETTERS[randomInt(CODE_LETTERS.length)];
  }

  let digits = '';
  for (let index = 0; index < CODE_DIGIT_COUNT; index += 1) {
    digits += CODE_DIGITS[randomInt(CODE_DIGITS.length)];
  }

  return `${letters}-${digits}`;
}
