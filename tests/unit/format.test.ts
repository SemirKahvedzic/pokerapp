import { describe, expect, it } from 'vitest';

import { truncateAtWord } from '@/lib/format';

/**
 * The preview of a long story description. What matters is that it never
 * exceeds the allowance, never ends mid-word when there is a word boundary to
 * use, and never ends in a dangling space before the ellipsis is appended.
 */
describe('truncateAtWord', () => {
  it('leaves text that already fits', () => {
    expect(truncateAtWord('Short enough', 100)).toBe('Short enough');
    expect(truncateAtWord('Exactly ten', 11)).toBe('Exactly ten');
  });

  it('cuts back to a word boundary', () => {
    expect(truncateAtWord('the specification says otherwise', 20)).toBe(
      'the specification',
    );
  });

  it('never returns more than the limit, or a trailing space', () => {
    const text = 'lorem ipsum dolor sit amet '.repeat(80);
    const cut = truncateAtWord(text, 1000);

    expect(cut.length).toBeLessThanOrEqual(1000);
    expect(cut).toBe(cut.trimEnd());
    expect(text.startsWith(cut)).toBe(true);
  });

  it('cuts an unbroken run where it lands', () => {
    // A bare URL or a stack trace has no boundary to find. Keeping the
    // allowance matters more than the boundary does.
    const url = `https://tracker.example.com/${'a'.repeat(2000)}`;
    expect(truncateAtWord(url, 50)).toHaveLength(50);
  });

  it('ignores a boundary that would throw most of the text away', () => {
    // One early space and then a wall of characters: breaking at index 1
    // would return "A" and call it a preview.
    const text = `A ${'x'.repeat(2000)}`;
    expect(truncateAtWord(text, 100)).toHaveLength(100);
  });
});
