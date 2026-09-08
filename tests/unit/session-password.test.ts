import { describe, expect, it } from 'vitest';

import { createSessionSchema, updateSessionSchema } from '@/lib/validation/session';

/**
 * The optional password field, and the empty string.
 *
 * An `<input>` that has been focused and left alone holds `''`, not
 * `undefined`. The schema said `min(4).optional()`, which accepts "absent" and
 * rejects "empty" - so clicking into the optional password field and typing
 * nothing made the form unsubmittable, and the resolver sent the moderator
 * back to a field they had deliberately left blank. The submit handler did map
 * `''` to null, but that runs after validation, which never passed.
 *
 * Blank means absent here, the same way `stripBlanks` treats a blank
 * environment variable.
 */

const valid = {
  name: 'Sprint 42',
  scaleType: 'FIBONACCI' as const,
  autoReveal: true,
  allowObservers: true,
  anonymousVoting: false,
  allowGuests: true,
  pushEstimates: false,
  view: 'STANDARD' as const,
  timerMode: 'COUNT_UP' as const,
};

describe('createSessionSchema password', () => {
  it('accepts a field that was touched and left empty', () => {
    const parsed = createSessionSchema.safeParse({ ...valid, password: '' });

    expect(parsed.success).toBe(true);
    // And it arrives as "no password", not as an empty one.
    expect(parsed.success && parsed.data.password).toBeNull();
  });

  it('accepts whitespace as blank', () => {
    const parsed = createSessionSchema.safeParse({ ...valid, password: '   ' });

    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data.password).toBeNull();
  });

  it('still accepts a real password, and null, and nothing at all', () => {
    expect(createSessionSchema.safeParse({ ...valid, password: 'letmein' }).success).toBe(
      true,
    );
    expect(createSessionSchema.safeParse({ ...valid, password: null }).success).toBe(
      true,
    );
    expect(createSessionSchema.safeParse(valid).success).toBe(true);
  });

  it('still refuses a password too short to be one', () => {
    // The point of the minimum is unchanged: this is about blank, not about
    // letting "ab" through.
    expect(createSessionSchema.safeParse({ ...valid, password: 'ab' }).success).toBe(
      false,
    );
  });

  it('trims a password rather than storing the spaces', () => {
    const parsed = createSessionSchema.safeParse({ ...valid, password: '  letmein  ' });

    expect(parsed.success && parsed.data.password).toBe('letmein');
  });
});

describe('updateSessionSchema password', () => {
  it('reads a blank field as clearing the password', () => {
    // Same input, same reasoning: the settings form binds the same kind of
    // field, and null is already how this schema says "remove it".
    const parsed = updateSessionSchema.safeParse({ password: '' });

    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data.password).toBeNull();
  });

  it('leaves it untouched when absent', () => {
    const parsed = updateSessionSchema.safeParse({ name: 'Renamed' });

    expect(parsed.success && 'password' in parsed.data).toBe(false);
  });
});
