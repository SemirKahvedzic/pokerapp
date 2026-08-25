import {
  ParticipantRole,
  RoundState,
  SessionEventType,
  StoryStatus,
} from '@/generated/prisma/enums';

import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../api/errors';
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES } from '../audit/actions';
import { recordAudit } from '../audit/log';
import {
  canManageStories,
  canModerateSession,
  canVote,
  type Actor,
} from '../auth/permissions';
import type { PrismaTransaction } from '../db';
import { isValidCardValue, parseCardValue } from '../estimation/scales';
import { calculateRoundStatistics, type CastVote } from '../estimation/stats';
import { countsAsPresent } from '../realtime/presence';
import { appendSessionEvent } from '../realtime/publisher';
import type { SessionSnapshotDto } from '../session/dto';
import { buildSnapshot, loadSessionRecord, toAuthContext } from '../session/snapshot';
import {
  canTransition,
  derivePhase,
  ESTIMATION_ACTIONS,
  type EstimationAction,
} from '../session/state-machine';
import { withSessionLock } from '../session/transaction';
import { openRound } from './round';

/**
 * Voting, revealing, re-voting and finalising.
 *
 * Every entry point runs inside `withSessionLock`, re-reads the round state
 * under that lock, and asks the state machine whether the move is legal
 * before touching anything. Two moderators pressing "Reveal" together
 * therefore produce one reveal and one 409, never two reveals or a partially
 * applied one.
 */

interface LiveRound {
  id: string;
  roundNumber: number;
  state: RoundState;
  storyId: string;
  votes: Array<{ userId: string; value: string }>;
}

interface LiveStory {
  id: string;
  status: StoryStatus;
  votingStartedAt: Date | null;
}

interface LiveContext {
  sessionId: string;
  scaleValues: string[];
  anonymousVoting: boolean;
  autoReveal: boolean;
  story: LiveStory;
  round: LiveRound;
  eligibleVoterCount: number;
}

/**
 * Load the session's current story and its active round under an open lock.
 *
 * Creates the first round on demand so that "the moderator moved to this
 * story" and "someone voted" both work without a separate "open voting" step.
 */
async function loadLiveContext(
  tx: PrismaTransaction,
  sessionId: string,
): Promise<LiveContext> {
  const session = await tx.planningSession.findUniqueOrThrow({
    where: { id: sessionId },
    select: {
      currentStoryId: true,
      scaleValues: true,
      anonymousVoting: true,
      autoReveal: true,
      participants: {
        where: { leftAt: null },
        select: { role: true, lastSeenAt: true },
      },
    },
  });

  if (!session.currentStoryId) {
    throw new ConflictError('No story is being estimated right now.');
  }

  const story = await tx.story.findUniqueOrThrow({
    where: { id: session.currentStoryId },
    select: {
      id: true,
      status: true,
      votingStartedAt: true,
      rounds: {
        orderBy: { roundNumber: 'desc' },
        take: 1,
        select: {
          id: true,
          roundNumber: true,
          state: true,
          storyId: true,
          votes: { select: { userId: true, value: true } },
        },
      },
    },
  });

  const now = new Date();
  const eligibleVoterCount = session.participants.filter(
    (participant) =>
      participant.role !== ParticipantRole.OBSERVER &&
      countsAsPresent(participant.lastSeenAt, now),
  ).length;

  const round = story.rounds[0] ?? (await openRound(tx, story.id, 1));

  return {
    sessionId,
    scaleValues: session.scaleValues,
    anonymousVoting: session.anonymousVoting,
    autoReveal: session.autoReveal,
    story: { id: story.id, status: story.status, votingStartedAt: story.votingStartedAt },
    round,
    eligibleVoterCount,
  };
}

function currentPhase(context: LiveContext) {
  return derivePhase({
    storyStatus: context.story.status,
    roundState: context.round.state,
    castVoteCount: context.round.votes.length,
    eligibleVoterCount: context.eligibleVoterCount,
  });
}

/** Throw a 409 with the state machine's own explanation when a move is illegal. */
function assertTransition(context: LiveContext, action: EstimationAction): void {
  const result = canTransition(currentPhase(context), action);
  if (!result.allowed) throw new ConflictError(result.reason);
}

// ---------------------------------------------------------------------------
// Voting
// ---------------------------------------------------------------------------

export interface VoteOutcome {
  seq: number;
  autoRevealed: boolean;
}

export async function submitVote(
  actor: Actor,
  sessionId: string,
  value: string,
): Promise<VoteOutcome> {
  const session = await loadSessionRecord({ id: sessionId });
  const authContext = toAuthContext(session, actor.id);

  if (!canVote(actor, authContext)) {
    throw new ForbiddenError(
      authContext.participantRole === ParticipantRole.OBSERVER
        ? 'Observers can watch the session but cannot vote.'
        : 'You cannot vote in this session.',
    );
  }

  return withSessionLock(sessionId, async (tx) => {
    const context = await loadLiveContext(tx, sessionId);
    assertTransition(context, ESTIMATION_ACTIONS.SUBMIT_VOTE);

    // The card must be on this session's own deck; a crafted request cannot
    // introduce a value the team never agreed to use.
    if (!isValidCardValue(context.scaleValues, value)) {
      throw new BadRequestError('That card is not part of this session.');
    }

    await tx.vote.upsert({
      // A person holds at most one vote per round, so changing your mind
      // updates in place rather than stacking votes.
      where: { roundId_userId: { roundId: context.round.id, userId: actor.id } },
      create: {
        roundId: context.round.id,
        userId: actor.id,
        value,
        numericValue: parseCardValue(value),
      },
      update: { value, numericValue: parseCardValue(value) },
    });

    const voteCount = await tx.vote.count({ where: { roundId: context.round.id } });

    let seq = await appendSessionEvent(tx, {
      sessionId,
      type: SessionEventType.VOTE_SUBMITTED,
      actorId: actor.id,
      // No value. This payload is replayed to every participant.
      payload: {
        roundId: context.round.id,
        userId: actor.id,
        voteCount,
        eligibleVoterCount: context.eligibleVoterCount,
      },
    });

    await recordAudit(tx, {
      actorId: actor.id,
      action: AUDIT_ACTIONS.VOTE_SUBMITTED,
      entityType: AUDIT_ENTITY_TYPES.VOTE_ROUND,
      entityId: context.round.id,
      sessionId,
      // Deliberately no value: the audit table outlives the reveal.
      metadata: { roundNumber: context.round.roundNumber },
    });

    const everyoneVoted =
      context.eligibleVoterCount > 0 && voteCount >= context.eligibleVoterCount;

    if (!everyoneVoted) return { seq, autoRevealed: false };

    seq = await appendSessionEvent(tx, {
      sessionId,
      type: SessionEventType.ALL_VOTED,
      actorId: null,
      payload: { roundId: context.round.id, voteCount },
    });

    if (!context.autoReveal) return { seq, autoRevealed: false };

    seq = await revealRoundInternal(tx, {
      sessionId,
      roundId: context.round.id,
      storyId: context.story.id,
      actorId: null,
    });

    return { seq, autoRevealed: true };
  });
}

export async function retractVote(actor: Actor, sessionId: string): Promise<number> {
  const session = await loadSessionRecord({ id: sessionId });
  if (!canVote(actor, toAuthContext(session, actor.id))) {
    throw new ForbiddenError('You cannot vote in this session.');
  }

  return withSessionLock(sessionId, async (tx) => {
    const context = await loadLiveContext(tx, sessionId);
    assertTransition(context, ESTIMATION_ACTIONS.RETRACT_VOTE);

    const deleted = await tx.vote.deleteMany({
      where: { roundId: context.round.id, userId: actor.id },
    });
    if (deleted.count === 0) {
      throw new NotFoundError('You have not voted on this story yet.');
    }

    const voteCount = await tx.vote.count({ where: { roundId: context.round.id } });

    return appendSessionEvent(tx, {
      sessionId,
      type: SessionEventType.VOTE_RETRACTED,
      actorId: actor.id,
      payload: {
        roundId: context.round.id,
        userId: actor.id,
        voteCount,
        eligibleVoterCount: context.eligibleVoterCount,
      },
    });
  });
}

// ---------------------------------------------------------------------------
// Reveal
// ---------------------------------------------------------------------------

/**
 * Flip the round face-up and freeze its statistics.
 *
 * Statistics are computed once here rather than on every read so that a
 * historic round can never change its numbers if the maths is later refined.
 */
async function revealRoundInternal(
  tx: PrismaTransaction,
  input: { sessionId: string; roundId: string; storyId: string; actorId: string | null },
): Promise<number> {
  const votes = await tx.vote.findMany({
    where: { roundId: input.roundId },
    select: { userId: true, value: true },
  });

  const stats = calculateRoundStatistics(votes as CastVote[]);

  // Conditional update: if a concurrent request already revealed this round,
  // zero rows match and we surface a conflict instead of double-revealing.
  const updated = await tx.voteRound.updateMany({
    where: { id: input.roundId, state: RoundState.VOTING },
    data: {
      state: RoundState.REVEALED,
      revealedAt: new Date(),
      revealedById: input.actorId,
      average: stats.average,
      median: stats.median,
      minValue: stats.min,
      maxValue: stats.max,
      consensus: stats.consensus,
      distribution: stats.distribution,
    },
  });

  if (updated.count === 0) {
    throw new ConflictError('These votes have already been revealed.');
  }

  await tx.story.update({
    where: { id: input.storyId },
    data: { status: StoryStatus.REVEALED },
  });

  await recordAudit(tx, {
    actorId: input.actorId,
    action: AUDIT_ACTIONS.VOTES_REVEALED,
    entityType: AUDIT_ENTITY_TYPES.VOTE_ROUND,
    entityId: input.roundId,
    sessionId: input.sessionId,
    metadata: { voteCount: votes.length, consensus: stats.consensus },
  });

  return appendSessionEvent(tx, {
    sessionId: input.sessionId,
    type: SessionEventType.VOTES_REVEALED,
    actorId: input.actorId,
    payload: { roundId: input.roundId, storyId: input.storyId },
  });
}

export async function revealVotes(
  actor: Actor,
  sessionId: string,
): Promise<SessionSnapshotDto> {
  const session = await loadSessionRecord({ id: sessionId });
  if (!canModerateSession(actor, toAuthContext(session, actor.id))) {
    throw new ForbiddenError('Only the session moderator can reveal the votes.');
  }

  await withSessionLock(sessionId, async (tx) => {
    const context = await loadLiveContext(tx, sessionId);
    assertTransition(context, ESTIMATION_ACTIONS.REVEAL);

    if (context.round.votes.length === 0) {
      throw new ConflictError('Nobody has voted yet.');
    }

    await revealRoundInternal(tx, {
      sessionId,
      roundId: context.round.id,
      storyId: context.story.id,
      actorId: actor.id,
    });
  });

  return buildSnapshot(await loadSessionRecord({ id: sessionId }), actor);
}

// ---------------------------------------------------------------------------
// Reset and re-vote
// ---------------------------------------------------------------------------

/** Clear the current round's votes, keeping the same round number. */
export async function resetVotes(
  actor: Actor,
  sessionId: string,
): Promise<SessionSnapshotDto> {
  const session = await loadSessionRecord({ id: sessionId });
  if (!canModerateSession(actor, toAuthContext(session, actor.id))) {
    throw new ForbiddenError('Only the session moderator can reset the votes.');
  }

  await withSessionLock(sessionId, async (tx) => {
    const context = await loadLiveContext(tx, sessionId);
    assertTransition(context, ESTIMATION_ACTIONS.RESET);

    await tx.vote.deleteMany({ where: { roundId: context.round.id } });

    await recordAudit(tx, {
      actorId: actor.id,
      action: AUDIT_ACTIONS.VOTES_RESET,
      entityType: AUDIT_ENTITY_TYPES.VOTE_ROUND,
      entityId: context.round.id,
      sessionId,
    });

    await appendSessionEvent(tx, {
      sessionId,
      type: SessionEventType.VOTES_RESET,
      actorId: actor.id,
      payload: { roundId: context.round.id, storyId: context.story.id },
    });
  });

  return buildSnapshot(await loadSessionRecord({ id: sessionId }), actor);
}

/**
 * Start a fresh round after a reveal.
 *
 * The revealed round is closed, not deleted: the point of a re-vote is that
 * "round 1 was 3/5/8/13, round 2 was 5/5/8/5" remains inspectable afterwards.
 */
export async function startRevote(
  actor: Actor,
  sessionId: string,
): Promise<SessionSnapshotDto> {
  const session = await loadSessionRecord({ id: sessionId });
  if (!canModerateSession(actor, toAuthContext(session, actor.id))) {
    throw new ForbiddenError('Only the session moderator can start a re-vote.');
  }

  await withSessionLock(sessionId, async (tx) => {
    const context = await loadLiveContext(tx, sessionId);
    const action =
      context.story.status === StoryStatus.ESTIMATED
        ? ESTIMATION_ACTIONS.REOPEN
        : ESTIMATION_ACTIONS.REVOTE;
    assertTransition(context, action);

    await tx.voteRound.update({
      where: { id: context.round.id },
      data: { state: RoundState.CLOSED, closedAt: new Date() },
    });

    const next = await openRound(tx, context.story.id, context.round.roundNumber + 1);

    if (action === ESTIMATION_ACTIONS.REOPEN) {
      // Reopening clears the recorded estimate; the new round will set it.
      await tx.story.update({
        where: { id: context.story.id },
        data: {
          finalEstimate: null,
          finalNumericEstimate: null,
          finalizedById: null,
          finalizedAt: null,
        },
      });
    }

    await recordAudit(tx, {
      actorId: actor.id,
      action:
        action === ESTIMATION_ACTIONS.REOPEN
          ? AUDIT_ACTIONS.ESTIMATE_REOPENED
          : AUDIT_ACTIONS.REVOTE_STARTED,
      entityType: AUDIT_ENTITY_TYPES.STORY,
      entityId: context.story.id,
      sessionId,
      metadata: { roundNumber: next.roundNumber },
    });

    await appendSessionEvent(tx, {
      sessionId,
      type: SessionEventType.REVOTE_STARTED,
      actorId: actor.id,
      payload: {
        storyId: context.story.id,
        roundId: next.id,
        roundNumber: next.roundNumber,
      },
    });
  });

  return buildSnapshot(await loadSessionRecord({ id: sessionId }), actor);
}

// ---------------------------------------------------------------------------
// Finalise
// ---------------------------------------------------------------------------

export async function finalizeEstimate(
  actor: Actor,
  sessionId: string,
  estimate: string,
): Promise<SessionSnapshotDto> {
  const session = await loadSessionRecord({ id: sessionId });
  if (!canModerateSession(actor, toAuthContext(session, actor.id))) {
    throw new ForbiddenError('Only the session moderator can set the final estimate.');
  }

  await withSessionLock(sessionId, async (tx) => {
    const context = await loadLiveContext(tx, sessionId);
    assertTransition(context, ESTIMATION_ACTIONS.FINALIZE);

    if (!isValidCardValue(context.scaleValues, estimate)) {
      throw new BadRequestError('That estimate is not one of this session’s cards.');
    }

    const now = new Date();
    const durationMs = context.story.votingStartedAt
      ? now.getTime() - context.story.votingStartedAt.getTime()
      : null;

    // Conditional on the story still being revealed, so a concurrent skip or
    // re-vote cannot be overwritten by a late finalize.
    const updated = await tx.story.updateMany({
      where: { id: context.story.id, status: StoryStatus.REVEALED },
      data: {
        status: StoryStatus.ESTIMATED,
        finalEstimate: estimate,
        finalNumericEstimate: parseCardValue(estimate),
        finalizedById: actor.id,
        finalizedAt: now,
        estimationDurationMs: durationMs,
      },
    });

    if (updated.count === 0) {
      throw new ConflictError('This story has already moved on.');
    }

    await tx.voteRound.update({
      where: { id: context.round.id },
      data: { state: RoundState.CLOSED, closedAt: now },
    });

    await recordAudit(tx, {
      actorId: actor.id,
      action: AUDIT_ACTIONS.ESTIMATE_FINALIZED,
      entityType: AUDIT_ENTITY_TYPES.STORY,
      entityId: context.story.id,
      sessionId,
      metadata: { estimate, roundNumber: context.round.roundNumber },
    });

    await appendSessionEvent(tx, {
      sessionId,
      type: SessionEventType.ESTIMATE_FINALIZED,
      actorId: actor.id,
      payload: { storyId: context.story.id, finalEstimate: estimate },
    });
  });

  return buildSnapshot(await loadSessionRecord({ id: sessionId }), actor);
}

// ---------------------------------------------------------------------------
// Skip
// ---------------------------------------------------------------------------

export async function skipStory(
  actor: Actor,
  sessionId: string,
): Promise<SessionSnapshotDto> {
  const session = await loadSessionRecord({ id: sessionId });
  const authContext = toAuthContext(session, actor.id);
  if (!canModerateSession(actor, authContext) && !canManageStories(actor, authContext)) {
    throw new ForbiddenError('Only the session moderator can skip a story.');
  }

  await withSessionLock(sessionId, async (tx) => {
    const context = await loadLiveContext(tx, sessionId);
    assertTransition(context, ESTIMATION_ACTIONS.SKIP);

    await tx.story.update({
      where: { id: context.story.id },
      data: { status: StoryStatus.SKIPPED },
    });

    if (context.round.state === RoundState.VOTING) {
      await tx.voteRound.update({
        where: { id: context.round.id },
        data: { state: RoundState.CLOSED, closedAt: new Date() },
      });
    }

    await recordAudit(tx, {
      actorId: actor.id,
      action: AUDIT_ACTIONS.STORY_SKIPPED,
      entityType: AUDIT_ENTITY_TYPES.STORY,
      entityId: context.story.id,
      sessionId,
    });

    await appendSessionEvent(tx, {
      sessionId,
      type: SessionEventType.STORY_SKIPPED,
      actorId: actor.id,
      payload: { storyId: context.story.id },
    });
  });

  return buildSnapshot(await loadSessionRecord({ id: sessionId }), actor);
}
