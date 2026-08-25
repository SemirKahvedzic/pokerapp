import { describe, expect, it } from 'vitest';

import { stripBlanks } from '@/lib/env';

/**
 * The failure this exists to prevent.
 *
 * A hosting dashboard makes it trivial to create an environment variable and
 * leave its value empty. Zod counts `''` as present, so `.optional()` and
 * `.default()` never apply and the build dies with messages that read like
 * the value is wrong rather than absent:
 *
 *   - AUTH_URL: Invalid URL
 *   - REALTIME_POLL_MS: Too small: expected number to be >0
 *   - ALLOW_GUEST_ACCESS: Invalid option: expected one of "true"|"false"
 *
 * Deleting a variable and blanking it must mean the same thing.
 */

describe('stripBlanks', () => {
  it('turns an empty string into undefined, so defaults apply', () => {
    expect(stripBlanks({ REALTIME_POLL_MS: '' })).toEqual({
      REALTIME_POLL_MS: undefined,
    });
  });

  it('treats whitespace-only as blank - a stray space is not a value', () => {
    expect(stripBlanks({ AUTH_URL: '   ' })).toEqual({ AUTH_URL: undefined });
    expect(stripBlanks({ AUTH_URL: '\t\n' })).toEqual({ AUTH_URL: undefined });
  });

  it('leaves real values exactly as they are, untrimmed', () => {
    // Trimming a real value would silently change it; only the blank check
    // trims. A password may legitimately begin or end with a space.
    const source = {
      DATABASE_URL: 'postgresql://u:p@host:5432/db',
      AUTH_SECRET: ' padded-secret ',
      REALTIME_POLL_MS: '2000',
    };
    expect(stripBlanks(source)).toEqual(source);
  });

  it('preserves already-undefined entries', () => {
    expect(stripBlanks({ MISSING: undefined })).toEqual({ MISSING: undefined });
  });

  it('does not treat "0" or "false" as blank', () => {
    // Falsy strings are real values; only emptiness means absent.
    expect(stripBlanks({ A: '0', B: 'false' })).toEqual({ A: '0', B: 'false' });
  });

  it('keeps every key, so nothing silently disappears from the parse', () => {
    const result = stripBlanks({ ONE: '', TWO: 'x', THREE: undefined });
    expect(Object.keys(result).sort()).toEqual(['ONE', 'THREE', 'TWO']);
  });
});
