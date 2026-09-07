import { RoundState, StoryStatus } from '@/generated/prisma/enums';

import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES } from '../audit/actions';
import { recordAudit } from '../audit/log';
import type { PrismaTransaction } from '../db';
import { autoEstimateFor, findDecidingRound } from '../estimation/rounds';
import { parseCardValue } from '../estimation/scales';

/**
 * Estimates the moderator never got round to setting.
 *
 * A story that was voted on and revealed, and then left behind while the room
 * moved on, used to finish the session with nothing recorded: it counted as
 * neither estimated nor skipped, it contributed no number to the average, and
 * - because the consensus rate is measured over estimated stories - a session
 * where this happened to every story reported 0% consensus while its own table
 * showed rows agreeing unanimously.
 *
 * So when the session is closed, each such story takes the card the votes
 * point at. Three deliberate limits:
 *
 *  - It happens at completion only. While the session is live the moderator
 *    has the consensus panel and their choice is the estimate; the tool must
 *    not race them to it.
 *  - Only rounds that were revealed count. Cards nobody turned over stay
 *    secret, session over or not.
 *  - A skipped story stays skipped and stays empty. Skipping is a decision,
 *    not an omission, and putting a number on it would misreport it.
 *
 * The estimate is recorded with no `finalizedById`, because no one chose it.
 * That null is what the summary reads to label the number as automatic.
 */
export async function autoEstimateUnfinishedStories(
  tx: PrismaTransaction,
  sessionId: string,
  actorId: string,
  at: Date,
): Promise<number> {
  const session = await tx.planningSession.findUniqueOrThrow({
    where: { id: sessionId },
    select: {
      scaleValues: true,
      stories: {
        where: {
          finalEstimate: null,
          status: { notIn: [StoryStatus.ESTIMATED, StoryStatus.SKIPPED] },
        },
        select: {
          id: true,
          rounds: {
            orderBy: { roundNumber: 'asc' },
            select: {
              id: true,
              state: true,
              revealedAt: true,
              votes: { select: { userId: true, value: true } },
            },
          },
        },
      },
    },
  });

  let filled = 0;

  for (const story of session.stories) {
    const estimate = autoEstimateFor(story.rounds, session.scaleValues);
    if (estimate === null) continue;

    // Conditional on the story still being unestimated, so a finalize landing
    // in parallel with the completion wins over this one.
    const updated = await tx.story.updateMany({
      where: { id: story.id, finalEstimate: null },
      data: {
        status: StoryStatus.ESTIMATED,
        finalEstimate: estimate,
        finalNumericEstimate: parseCardValue(estimate),
        finalizedAt: at,
      },
    });
    if (updated.count === 0) continue;

    // A decided round is a closed round, however it was decided.
    const deciding = findDecidingRound(story.rounds);
    if (deciding && deciding.state !== RoundState.CLOSED) {
      await tx.voteRound.update({
        where: { id: deciding.id },
        data: { state: RoundState.CLOSED, closedAt: at },
      });
    }

    await recordAudit(tx, {
      actorId,
      action: AUDIT_ACTIONS.ESTIMATE_FINALIZED,
      entityType: AUDIT_ENTITY_TYPES.STORY,
      entityId: story.id,
      sessionId,
      metadata: { estimate, automatic: true },
    });

    filled += 1;
  }

  return filled;
}
