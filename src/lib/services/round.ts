import { RoundState, StoryStatus } from '@/generated/prisma/enums';

import type { PrismaTransaction } from '../db';

/**
 * Round creation, shared by the vote service (which opens a round lazily on
 * the first vote) and the story service (which opens one as soon as a story
 * becomes current, so the deck is live the instant the room switches story).
 */

export interface OpenedRound {
  id: string;
  roundNumber: number;
  state: RoundState;
  storyId: string;
  votes: Array<{ userId: string; value: string }>;
}

export async function openRound(
  tx: PrismaTransaction,
  storyId: string,
  roundNumber: number,
): Promise<OpenedRound> {
  const round = await tx.voteRound.create({
    data: { storyId, roundNumber, state: RoundState.VOTING },
    select: { id: true, roundNumber: true, state: true, storyId: true },
  });

  await tx.story.update({
    where: { id: storyId },
    data: {
      status: StoryStatus.VOTING,
      // Stamped on the first round only, so the per-story duration spans the
      // whole estimation including any re-votes.
      ...(roundNumber === 1 ? { votingStartedAt: new Date() } : {}),
    },
  });

  return { ...round, votes: [] };
}

/**
 * Make sure a story that is being estimated has an open round.
 *
 * Returns null when the story is already finished (estimated or skipped) -
 * moving to such a story must not silently reopen it.
 */
export async function ensureOpenRound(
  tx: PrismaTransaction,
  storyId: string,
): Promise<OpenedRound | null> {
  const story = await tx.story.findUniqueOrThrow({
    where: { id: storyId },
    select: {
      status: true,
      rounds: {
        orderBy: { roundNumber: 'desc' },
        take: 1,
        select: { id: true, roundNumber: true, state: true, storyId: true },
      },
    },
  });

  if (story.status === StoryStatus.ESTIMATED || story.status === StoryStatus.SKIPPED) {
    return null;
  }

  const latest = story.rounds[0];
  if (latest && latest.state !== RoundState.CLOSED) {
    return { ...latest, votes: [] };
  }

  return openRound(tx, storyId, (latest?.roundNumber ?? 0) + 1);
}
