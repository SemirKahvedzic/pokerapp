import { describe, expect, it } from 'vitest';

import { RoundState } from '@/generated/prisma/enums';
import { autoEstimateFor, findDecidingRound } from '@/lib/estimation/rounds';
import { ESTIMATION_SCALES } from '@/lib/estimation/scales';

/**
 * The estimate a story gets when the session is closed without one.
 *
 * The rule has to be conservative in exactly two places: it never reads cards
 * that were not revealed, and it says nothing when the votes say nothing.
 */

const FIBONACCI = ESTIMATION_SCALES.FIBONACCI.values;

const votes = (...values: string[]) =>
  values.map((value, index) => ({ userId: `u${index}`, value }));

const round = (
  state: RoundState,
  values: string[],
  { revealed = false }: { revealed?: boolean } = {},
) => ({
  state,
  revealedAt: revealed ? new Date('2026-09-07T10:00:00Z') : null,
  votes: votes(...values),
});

describe('findDecidingRound', () => {
  it('takes the last revealed round, not the last round', () => {
    // A re-vote that is still open must not displace the round that was
    // actually turned over.
    const rounds = [
      round(RoundState.CLOSED, ['3', '5'], { revealed: true }),
      round(RoundState.CLOSED, ['8', '8'], { revealed: true }),
      round(RoundState.VOTING, ['13']),
    ];
    expect(findDecidingRound(rounds)?.votes.map((vote) => vote.value)).toEqual([
      '8',
      '8',
    ]);
  });

  it('counts a round marked revealed even before it is closed', () => {
    const rounds = [round(RoundState.REVEALED, ['5', '5'])];
    expect(findDecidingRound(rounds)).not.toBeNull();
  });

  it('finds nothing when no round was ever revealed', () => {
    expect(findDecidingRound([round(RoundState.VOTING, ['5', '8'])])).toBeNull();
    expect(findDecidingRound([])).toBeNull();
  });
});

describe('autoEstimateFor', () => {
  it('records the majority card', () => {
    const rounds = [round(RoundState.REVEALED, ['5', '5', '8'], { revealed: true })];
    expect(autoEstimateFor(rounds, FIBONACCI)).toBe('5');
  });

  it('rounds a split to a card that exists on the deck', () => {
    // 13 and 8 average to 10.5, which is not a Fibonacci card. Ties round up.
    const rounds = [round(RoundState.REVEALED, ['13', '8'], { revealed: true })];
    expect(autoEstimateFor(rounds, FIBONACCI)).toBe('13');
  });

  it('leaves an unrevealed story alone', () => {
    // Cards nobody turned over stay secret, session over or not.
    const rounds = [round(RoundState.VOTING, ['5', '5'])];
    expect(autoEstimateFor(rounds, FIBONACCI)).toBeNull();
  });

  it('says nothing when the team said nothing', () => {
    const rounds = [round(RoundState.REVEALED, ['?', '?'], { revealed: true })];
    expect(autoEstimateFor(rounds, FIBONACCI)).toBeNull();
    expect(
      autoEstimateFor([round(RoundState.REVEALED, [], { revealed: true })], FIBONACCI),
    ).toBeNull();
  });

  it('uses the votes from the deciding round only', () => {
    const rounds = [
      round(RoundState.CLOSED, ['1', '1'], { revealed: true }),
      round(RoundState.REVEALED, ['21', '21'], { revealed: true }),
    ];
    expect(autoEstimateFor(rounds, FIBONACCI)).toBe('21');
  });
});
