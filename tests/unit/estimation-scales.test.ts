import { describe, expect, it } from 'vitest';

import { EstimationScaleType } from '@/generated/prisma/enums';
import {
  CARD_HALF,
  CARD_INFINITY,
  CARD_UNKNOWN,
  compareCardValues,
  ESTIMATION_SCALES,
  isNumericCard,
  isValidCardValue,
  normalizeCustomValues,
  parseCardValue,
  resolveScaleValues,
} from '@/lib/estimation/scales';

describe('parseCardValue', () => {
  it('parses plain numbers', () => {
    expect(parseCardValue('0')).toBe(0);
    expect(parseCardValue('5')).toBe(5);
    expect(parseCardValue('55')).toBe(55);
  });

  it('parses the half-point card in both notations', () => {
    expect(parseCardValue(CARD_HALF)).toBe(0.5);
    expect(parseCardValue('1/2')).toBe(0.5);
  });

  it('returns null for cards that express "no estimate" rather than a size', () => {
    // This is what stops a "?" from dragging the team average towards zero.
    expect(parseCardValue(CARD_UNKNOWN)).toBeNull();
    expect(parseCardValue(CARD_INFINITY)).toBeNull();
  });

  it('returns null for t-shirt sizes', () => {
    for (const size of ['XS', 'S', 'M', 'L', 'XL', 'XXL']) {
      expect(parseCardValue(size)).toBeNull();
    }
  });

  it('tolerates surrounding whitespace and rejects blanks', () => {
    expect(parseCardValue('  8  ')).toBe(8);
    expect(parseCardValue('')).toBeNull();
    expect(parseCardValue('   ')).toBeNull();
  });

  it('rejects values that are not finite numbers', () => {
    expect(parseCardValue('NaN')).toBeNull();
    expect(parseCardValue('Infinity')).toBeNull();
    expect(parseCardValue('12abc')).toBeNull();
  });
});

describe('isNumericCard', () => {
  it('separates sizing cards from special cards', () => {
    expect(isNumericCard('13')).toBe(true);
    expect(isNumericCard(CARD_HALF)).toBe(true);
    expect(isNumericCard(CARD_UNKNOWN)).toBe(false);
    expect(isNumericCard('M')).toBe(false);
  });
});

describe('built-in scales', () => {
  it('matches the documented Fibonacci deck', () => {
    expect(ESTIMATION_SCALES[EstimationScaleType.FIBONACCI].values).toEqual([
      '1',
      '2',
      '3',
      '5',
      '8',
      '13',
      '21',
      '34',
      '55',
      CARD_INFINITY,
      CARD_UNKNOWN,
    ]);
  });

  it('matches the documented modified Fibonacci deck', () => {
    expect(ESTIMATION_SCALES[EstimationScaleType.MODIFIED_FIBONACCI].values).toEqual([
      '0',
      CARD_HALF,
      '1',
      '2',
      '3',
      '5',
      '8',
      '13',
      '21',
      CARD_UNKNOWN,
    ]);
  });

  it('marks the t-shirt deck as non-numeric', () => {
    const tshirt = ESTIMATION_SCALES[EstimationScaleType.TSHIRT];
    expect(tshirt.numeric).toBe(false);
    expect(tshirt.values).toEqual(['XS', 'S', 'M', 'L', 'XL', 'XXL']);
  });
});

describe('resolveScaleValues', () => {
  it('returns the preset deck for built-in scales', () => {
    expect(resolveScaleValues(EstimationScaleType.TSHIRT)).toEqual([
      'XS',
      'S',
      'M',
      'L',
      'XL',
      'XXL',
    ]);
  });

  it('returns the moderator deck for custom scales', () => {
    expect(resolveScaleValues(EstimationScaleType.CUSTOM, ['a', 'b'])).toEqual([
      'a',
      'b',
    ]);
  });
});

describe('normalizeCustomValues', () => {
  it('trims, drops blanks and de-duplicates while keeping entry order', () => {
    expect(normalizeCustomValues([' 3 ', '1', '', '3', '  ', '2', '1'])).toEqual([
      '3',
      '1',
      '2',
    ]);
  });
});

describe('isValidCardValue', () => {
  const deck = ['1', '2', '3', CARD_UNKNOWN];

  it('accepts a card that is on the deck', () => {
    expect(isValidCardValue(deck, '2')).toBe(true);
    expect(isValidCardValue(deck, CARD_UNKNOWN)).toBe(true);
  });

  it('rejects a card that is not on the deck', () => {
    // A crafted request must not be able to introduce its own value.
    expect(isValidCardValue(deck, '999')).toBe(false);
    expect(isValidCardValue(deck, 'XL')).toBe(false);
    expect(isValidCardValue(deck, '')).toBe(false);
  });
});

describe('compareCardValues', () => {
  it('orders numbers by size and pushes special cards to the end', () => {
    const sorted = ['?', '13', '1', '∞', '5'].sort(compareCardValues);
    expect(sorted).toEqual(['1', '5', '13', '?', '∞']);
  });
});
