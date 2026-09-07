import { RoundState } from '@/generated/prisma/enums';

import { suggestEstimate, type CastVote } from './stats';

/**
 * Which round decided a story, and what it says.
 *
 * A story can carry several rounds - a team discusses, re-votes, converges -
 * and every consumer of that history wants the same one: the last round whose
 * cards were actually turned over. Counting earlier rounds would penalise a
 * team for discussing, and unrevealed cards are still secret.
 *
 * The summary, the frozen end-of-session result and the automatic estimate all
 * read the same round through here, so the votes shown next to a story are
 * always the votes its numbers came from.
 */

export interface DecidableRound {
  readonly state: RoundState;
  readonly revealedAt: Date | null;
  readonly votes: readonly CastVote[];
}

/** Rounds must be in `roundNumber` order; the last revealed one wins. */
export function findDecidingRound<T extends DecidableRound>(
  rounds: readonly T[],
): T | null {
  for (let index = rounds.length - 1; index >= 0; index -= 1) {
    const round = rounds[index] as T;
    if (round.revealedAt !== null || round.state === RoundState.REVEALED) return round;
  }
  return null;
}

/**
 * The estimate to record for a story nobody finalised, or null when the votes
 * do not support one - an unrevealed story, or a round that landed on "?".
 * Silence is the honest answer there; a made-up number is not.
 */
export function autoEstimateFor(
  rounds: readonly DecidableRound[],
  scaleValues: readonly string[],
): string | null {
  const deciding = findDecidingRound(rounds);
  if (deciding === null) return null;
  return suggestEstimate(deciding.votes, scaleValues);
}
