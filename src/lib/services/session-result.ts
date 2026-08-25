import { RoundState, StoryStatus } from '@/generated/prisma/enums';

import type { PrismaTransaction } from '../db';
import { parseCardValue } from '../estimation/scales';
import { hasConsensus } from '../estimation/stats';

/**
 * The end-of-session snapshot.
 *
 * Computed once, when the session is completed, and stored. History and
 * analytics pages then read one row instead of walking every round of every
 * story - and, more importantly, the numbers shown for a past session never
 * change afterwards, even if the statistics code is later improved.
 */

export interface SessionResultTotals {
  totalStories: number;
  estimatedStories: number;
  skippedStories: number;
  pendingStories: number;
  durationMs: number;
  averageEstimate: number | null;
  consensusRate: number;
  totalRounds: number;
  participantCount: number;
}

export async function computeSessionResult(
  tx: PrismaTransaction,
  sessionId: string,
  completedAt: Date,
): Promise<SessionResultTotals> {
  const session = await tx.planningSession.findUniqueOrThrow({
    where: { id: sessionId },
    select: {
      startedAt: true,
      timerAccumulatedMs: true,
      stories: {
        select: {
          status: true,
          finalNumericEstimate: true,
          rounds: {
            select: {
              state: true,
              revealedAt: true,
              votes: { select: { userId: true, value: true } },
            },
            orderBy: { roundNumber: 'asc' },
          },
        },
      },
      _count: { select: { participants: true } },
    },
  });

  const stories = session.stories;

  const estimated = stories.filter((story) => story.status === StoryStatus.ESTIMATED);
  const skipped = stories.filter((story) => story.status === StoryStatus.SKIPPED);
  const pending = stories.filter(
    (story) =>
      story.status !== StoryStatus.ESTIMATED && story.status !== StoryStatus.SKIPPED,
  );

  const numericEstimates = estimated
    .map((story) => story.finalNumericEstimate)
    .filter((value): value is number => value !== null);

  const averageEstimate =
    numericEstimates.length > 0
      ? Math.round(
          (numericEstimates.reduce((sum, value) => sum + value, 0) /
            numericEstimates.length) *
            100,
        ) / 100
      : null;

  /**
   * Consensus is judged on the round that actually decided the estimate - the
   * last revealed one. Counting every round would penalise a team that
   * discussed and then converged, which is exactly the behaviour we want.
   */
  const consensusReached = estimated.filter((story) => {
    const decidingRound = [...story.rounds]
      .reverse()
      .find((round) => round.revealedAt !== null || round.state === RoundState.REVEALED);
    return decidingRound ? hasConsensus(decidingRound.votes) : false;
  }).length;

  const consensusRate =
    estimated.length > 0
      ? Math.round((consensusReached / estimated.length) * 1000) / 1000
      : 0;

  const totalRounds = stories.reduce((sum, story) => sum + story.rounds.length, 0);

  // Wall-clock length of the meeting. The timer is a moderator tool and may
  // have been paused, so it is only a fallback for sessions never started.
  const durationMs = session.startedAt
    ? Math.max(0, completedAt.getTime() - session.startedAt.getTime())
    : session.timerAccumulatedMs;

  const totals: SessionResultTotals = {
    totalStories: stories.length,
    estimatedStories: estimated.length,
    skippedStories: skipped.length,
    pendingStories: pending.length,
    durationMs,
    averageEstimate,
    consensusRate,
    totalRounds,
    participantCount: session._count.participants,
  };

  await tx.sessionResult.upsert({
    where: { sessionId },
    create: { sessionId, ...totals, computedAt: completedAt },
    update: { ...totals, computedAt: completedAt },
  });

  return totals;
}

/** Numeric projection stored alongside a final estimate, for analytics. */
export function numericEstimateOf(estimate: string): number | null {
  return parseCardValue(estimate);
}
