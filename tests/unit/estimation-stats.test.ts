import { describe, expect, it } from 'vitest';

import {
  buildDistribution,
  calculateAverage,
  calculateMedian,
  calculateMode,
  calculateRoundStatistics,
  hasConsensus,
  suggestEstimate,
  type CastVote,
} from '@/lib/estimation/stats';

const FIBONACCI = ['1', '2', '3', '5', '8', '13', '21', '34', '55', '∞', '?'];

function votes(...values: string[]): CastVote[] {
  return values.map((value, index) => ({ userId: `user-${index}`, value }));
}

describe('calculateAverage', () => {
  it('returns null when there is nothing to average', () => {
    expect(calculateAverage([])).toBeNull();
  });

  it('averages and rounds to two decimals', () => {
    expect(calculateAverage([3, 5, 5, 8])).toBe(5.25);
    expect(calculateAverage([1, 2])).toBe(1.5);
    expect(calculateAverage([1, 1, 2])).toBe(1.33);
  });
});

describe('calculateMedian', () => {
  it('returns null for an empty set', () => {
    expect(calculateMedian([])).toBeNull();
  });

  it('takes the middle value for an odd count', () => {
    expect(calculateMedian([5, 1, 3])).toBe(3);
  });

  it('averages the two middle values for an even count', () => {
    expect(calculateMedian([3, 5, 5, 8])).toBe(5);
    expect(calculateMedian([1, 2, 3, 8])).toBe(2.5);
  });

  it('does not depend on input order', () => {
    expect(calculateMedian([8, 3, 5, 5])).toBe(calculateMedian([3, 5, 5, 8]));
  });
});

describe('hasConsensus', () => {
  it('is true when everyone picked the same card', () => {
    expect(hasConsensus(votes('5', '5', '5'))).toBe(true);
  });

  it('is false when anyone differs', () => {
    expect(hasConsensus(votes('5', '5', '8'))).toBe(false);
  });

  it('is false for a single vote, because nobody agreed on anything', () => {
    expect(hasConsensus(votes('5'))).toBe(false);
  });

  it('is false for no votes', () => {
    expect(hasConsensus([])).toBe(false);
  });

  it('recognises unanimous non-numeric cards', () => {
    expect(hasConsensus(votes('M', 'M'))).toBe(true);
  });
});

describe('buildDistribution', () => {
  it('counts each face and orders by card size', () => {
    expect(buildDistribution(votes('8', '5', '5', '?'))).toEqual({
      '5': 2,
      '8': 1,
      '?': 1,
    });
    expect(Object.keys(buildDistribution(votes('13', '1', '?', '5')))).toEqual([
      '1',
      '5',
      '13',
      '?',
    ]);
  });
});

describe('calculateMode', () => {
  it('returns the single most common face', () => {
    expect(calculateMode({ '5': 3, '8': 1 })).toEqual(['5']);
  });

  it('returns every tied face', () => {
    expect(calculateMode({ '5': 2, '8': 2, '3': 1 })).toEqual(['5', '8']);
  });

  it('returns nothing for an empty distribution', () => {
    expect(calculateMode({})).toEqual([]);
  });
});

describe('calculateRoundStatistics', () => {
  it('reproduces the worked example from the product spec', () => {
    // Alex 5, John 8, Sarah 5, Mike 3 -> average 5.25, median 5, 3..8, no consensus
    const stats = calculateRoundStatistics(votes('5', '8', '5', '3'));

    expect(stats.average).toBe(5.25);
    expect(stats.median).toBe(5);
    expect(stats.min).toBe(3);
    expect(stats.max).toBe(8);
    expect(stats.spread).toBe(5);
    expect(stats.consensus).toBe(false);
    expect(stats.totalVotes).toBe(4);
    expect(stats.numericVoteCount).toBe(4);
    expect(stats.mode).toEqual(['5']);
  });

  it('excludes non-estimating cards from the numbers but keeps them visible', () => {
    const stats = calculateRoundStatistics(votes('5', '5', '?', '∞'));

    // Only the two 5s feed the maths...
    expect(stats.average).toBe(5);
    expect(stats.median).toBe(5);
    expect(stats.numericVoteCount).toBe(2);
    // ...but the team still sees that two people abstained.
    expect(stats.totalVotes).toBe(4);
    expect(stats.distribution).toEqual({ '5': 2, '?': 1, '∞': 1 });
  });

  it('reports no numbers at all for a purely non-numeric deck', () => {
    const stats = calculateRoundStatistics(votes('M', 'L', 'M'));

    expect(stats.average).toBeNull();
    expect(stats.median).toBeNull();
    expect(stats.min).toBeNull();
    expect(stats.max).toBeNull();
    expect(stats.spread).toBeNull();
    expect(stats.mode).toEqual(['M']);
  });

  it('handles an empty round without throwing', () => {
    const stats = calculateRoundStatistics([]);

    expect(stats.totalVotes).toBe(0);
    expect(stats.average).toBeNull();
    expect(stats.consensus).toBe(false);
    expect(stats.distribution).toEqual({});
  });

  it('reports zero spread on unanimous numeric votes', () => {
    const stats = calculateRoundStatistics(votes('8', '8', '8'));
    expect(stats.spread).toBe(0);
    expect(stats.consensus).toBe(true);
  });
});

describe('suggestEstimate', () => {
  it('suggests an outright majority face', () => {
    expect(suggestEstimate(votes('5', '5', '5', '8'), FIBONACCI)).toBe('5');
  });

  it('rounds to a real card rather than inventing a fractional estimate', () => {
    // Median of 3,5,8,8 is 6.5, which is not on the deck; 8 is the nearest.
    expect(suggestEstimate(votes('3', '5', '8', '8'), FIBONACCI)).toBe('8');
  });

  it('rounds up when the median sits exactly between two cards', () => {
    // Median 4 is equidistant from 3 and 5; teams round up, not down.
    expect(suggestEstimate(votes('3', '5'), FIBONACCI)).toBe('5');
  });

  it('falls back to the most common face on a non-numeric deck', () => {
    expect(suggestEstimate(votes('M', 'M', 'L'), ['XS', 'S', 'M', 'L'])).toBe('M');
  });

  it('offers nothing when a non-numeric deck is tied', () => {
    expect(suggestEstimate(votes('M', 'L'), ['XS', 'S', 'M', 'L'])).toBeNull();
  });

  it('returns null when nobody voted', () => {
    expect(suggestEstimate([], FIBONACCI)).toBeNull();
  });

  it('returns null when every vote was an abstention', () => {
    expect(suggestEstimate(votes('?', '?'), FIBONACCI)).toBeNull();
  });
});
