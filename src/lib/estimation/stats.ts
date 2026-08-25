import { compareCardValues, isNumericCard, parseCardValue } from './scales';

/**
 * Round statistics.
 *
 * Pure functions over a list of cast votes - no database, no framework - so
 * the maths can be unit tested exhaustively and reused by the reveal panel,
 * the session summary and the analytics page without duplication.
 */

export interface CastVote {
  readonly userId: string;
  readonly value: string;
}

export interface RoundStatistics {
  /** Every vote cast, including "?" and infinity. */
  readonly totalVotes: number;
  /** Votes that carry a size and therefore feed the averages. */
  readonly numericVoteCount: number;
  readonly average: number | null;
  readonly median: number | null;
  readonly min: number | null;
  readonly max: number | null;
  /** max - min across numeric votes; 0 means perfect numeric agreement. */
  readonly spread: number | null;
  /** True when at least two people voted and every face was identical. */
  readonly consensus: boolean;
  /** Card face -> number of votes, ordered by card size. */
  readonly distribution: Record<string, number>;
  /** The most frequently chosen face(s). More than one entry means a tie. */
  readonly mode: readonly string[];
}

/** Round to at most two decimal places without trailing float noise. */
function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function calculateAverage(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sum = values.reduce((total, value) => total + value, 0);
  return round2(sum / values.length);
}

export function calculateMedian(values: readonly number[]): number | null {
  if (values.length === 0) return null;

  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);

  if (sorted.length % 2 === 1) {
    return round2(sorted[middle] as number);
  }
  return round2(((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2);
}

/**
 * Consensus means the team actually agreed: everyone who voted picked the
 * same card. A single vote is not consensus - there was nothing to agree on.
 */
export function hasConsensus(votes: readonly CastVote[]): boolean {
  if (votes.length < 2) return false;
  const first = votes[0]?.value;
  return votes.every((vote) => vote.value === first);
}

export function buildDistribution(votes: readonly CastVote[]): Record<string, number> {
  const counts = new Map<string, number>();
  for (const vote of votes) {
    counts.set(vote.value, (counts.get(vote.value) ?? 0) + 1);
  }

  // Ordered by card size so the reveal chart reads left-to-right like the deck.
  return Object.fromEntries(
    [...counts.entries()].sort(([a], [b]) => compareCardValues(a, b)),
  );
}

export function calculateMode(distribution: Record<string, number>): string[] {
  const entries = Object.entries(distribution);
  if (entries.length === 0) return [];

  const highest = Math.max(...entries.map(([, count]) => count));
  return entries.filter(([, count]) => count === highest).map(([value]) => value);
}

export function calculateRoundStatistics(votes: readonly CastVote[]): RoundStatistics {
  const numericValues = votes
    .map((vote) => parseCardValue(vote.value))
    .filter((value): value is number => value !== null);

  const distribution = buildDistribution(votes);
  const min = numericValues.length > 0 ? Math.min(...numericValues) : null;
  const max = numericValues.length > 0 ? Math.max(...numericValues) : null;

  return {
    totalVotes: votes.length,
    numericVoteCount: numericValues.length,
    average: calculateAverage(numericValues),
    median: calculateMedian(numericValues),
    min,
    max,
    spread: min !== null && max !== null ? round2(max - min) : null,
    consensus: hasConsensus(votes),
    distribution,
    mode: calculateMode(distribution),
  };
}

/**
 * The card the moderator is most likely to pick, offered as a one-click
 * default on the consensus panel.
 *
 * Prefers an outright majority face; otherwise falls back to the deck card
 * nearest the median, because rounding to a real card is what teams do in
 * practice (an average of 6.5 is recorded as 8, never as 6.5).
 */
export function suggestEstimate(
  votes: readonly CastVote[],
  scaleValues: readonly string[],
): string | null {
  if (votes.length === 0) return null;

  const stats = calculateRoundStatistics(votes);
  const deckIsNumeric = scaleValues.some(isNumericCard);

  if (stats.mode.length === 1) {
    const topFace = stats.mode[0] as string;
    const topCount = stats.distribution[topFace] ?? 0;
    const isMajority = topCount * 2 > votes.length;
    // A majority of "?" is a majority of "we don't know", which is never a
    // usable estimate on a sizing deck - the moderator should re-vote or skip.
    const isUsableFace = isNumericCard(topFace) || !deckIsNumeric;
    if (isMajority && isUsableFace) return topFace;
  }

  if (stats.median === null) {
    // A non-numeric deck (t-shirt sizes): the most common face is the best
    // available suggestion, and ties are left for the moderator to break.
    if (!deckIsNumeric) {
      return stats.mode.length === 1 ? (stats.mode[0] as string) : null;
    }
    // A numeric deck where nobody committed to a size.
    return null;
  }

  const median = stats.median;
  const numericFaces = scaleValues
    .map((face) => ({ face, value: parseCardValue(face) }))
    .filter((entry): entry is { face: string; value: number } => entry.value !== null);

  if (numericFaces.length === 0) return null;

  // Ties round up: teams overestimate rather than underestimate when split.
  return numericFaces.reduce((best, candidate) => {
    const bestDistance = Math.abs(best.value - median);
    const candidateDistance = Math.abs(candidate.value - median);
    if (candidateDistance < bestDistance) return candidate;
    if (candidateDistance === bestDistance && candidate.value > best.value)
      return candidate;
    return best;
  }).face;
}
