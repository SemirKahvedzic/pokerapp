import {
  ParticipantRole,
  RoundState,
  type SessionStatus,
  StoryStatus,
} from '@/generated/prisma/enums';

import { NotFoundError } from '../api/errors';
import {
  canManageStories,
  canModerateSession,
  canVote,
  isSessionModerator,
  type Actor,
  type SessionAuthContext,
} from '../auth/permissions';
import type { Prisma } from '@/generated/prisma/client';

import { prisma } from '../db';
import { reactionsSupported } from '../realtime/subscriber';
import type {
  ParticipantDto,
  SessionHeaderDto,
  SessionSnapshotDto,
  SessionSettingsDto,
  StoryDto,
  StorySummaryDto,
  TimerStateDto,
  ViewerDto,
} from './dto';
import {
  countEligibleVoters,
  serializeParticipant,
  serializeRound,
  serializeRoundHistory,
  serializeUser,
  type ParticipantRow,
  type RoundRow,
} from './serialize';
import { derivePhase } from './state-machine';

/**
 * Building the room snapshot.
 *
 * This is the only read path the session room uses. Because redaction happens
 * here (via `serializeRound`) and the SSE layer asks clients to re-read the
 * snapshot after any structural change, there is exactly one place where the
 * rule "no vote values before reveal" has to be correct.
 */

const USER_SELECT = {
  id: true,
  name: true,
  image: true,
  isGuest: true,
} as const;

const ROUND_INCLUDE = {
  revealedBy: { select: USER_SELECT },
  votes: {
    include: { user: { select: USER_SELECT } },
    orderBy: { submittedAt: 'asc' },
  },
} as const;

const SESSION_INCLUDE = {
  team: { select: { id: true, name: true } },
  createdBy: { select: USER_SELECT },
  participants: {
    where: { leftAt: null },
    include: { user: { select: USER_SELECT } },
    orderBy: { joinedAt: 'asc' },
  },
  stories: {
    orderBy: { position: 'asc' },
    select: {
      id: true,
      position: true,
      title: true,
      status: true,
      priority: true,
      externalKey: true,
      finalEstimate: true,
    },
  },
  currentStory: {
    include: {
      assignee: { select: USER_SELECT },
      finalizedBy: { select: USER_SELECT },
      rounds: { orderBy: { roundNumber: 'asc' }, include: ROUND_INCLUDE },
    },
  },
} as const;

/** The exact shape SESSION_INCLUDE produces, derived rather than restated. */
type SessionWithRelations = Prisma.PlanningSessionGetPayload<{
  include: typeof SESSION_INCLUDE;
}>;

/** Look a session up by its id or by the code people type to join. */
export async function loadSessionRecord(
  identifier: { id: string } | { code: string },
): Promise<SessionWithRelations> {
  const record = await prisma.planningSession.findUnique({
    where: identifier as { id: string },
    include: SESSION_INCLUDE,
  });

  if (!record) {
    throw new NotFoundError('This planning session could not be found.');
  }
  return record;
}

/**
 * The minimum a caller must load to make an authorization decision.
 *
 * Declared structurally rather than as the full session type so that a page
 * needing only an access check can select four columns instead of the whole
 * room.
 */
export interface AuthContextSource {
  readonly createdById: string;
  readonly status: SessionStatus;
  readonly allowObservers: boolean;
  readonly participants: ReadonlyArray<{
    readonly userId: string;
    readonly role: ParticipantRole;
  }>;
}

/** The context the permission predicates need, derived from a loaded session. */
export function toAuthContext(
  session: AuthContextSource,
  actorId: string,
): SessionAuthContext {
  const participant = session.participants.find((entry) => entry.userId === actorId);
  return {
    createdById: session.createdById,
    status: session.status,
    allowObservers: session.allowObservers,
    participantRole: participant?.role ?? null,
  };
}

function toHeader(session: SessionWithRelations): SessionHeaderDto {
  return {
    id: session.id,
    code: session.code,
    name: session.name,
    description: session.description,
    status: session.status,
    isDemo: session.isDemo,
    team: session.team ? { id: session.team.id, name: session.team.name } : null,
    createdBy: serializeUser(session.createdBy),
    startedAt: session.startedAt?.toISOString() ?? null,
    completedAt: session.completedAt?.toISOString() ?? null,
    createdAt: session.createdAt.toISOString(),
  };
}

function toSettings(session: SessionWithRelations): SessionSettingsDto {
  return {
    scaleType: session.scaleType,
    scaleValues: session.scaleValues,
    autoReveal: session.autoReveal,
    allowObservers: session.allowObservers,
    anonymousVoting: session.anonymousVoting,
    allowGuests: session.allowGuests,
    pushEstimates: session.pushEstimates,
    view: session.view,
    // Never expose the hash itself, only whether one is set.
    hasPassword: session.passwordHash !== null,
    timerMode: session.timerMode,
    perStorySeconds: session.perStorySeconds,
  };
}

export function toTimerState(session: SessionWithRelations): TimerStateDto {
  return {
    mode: session.timerMode,
    running: session.timerStartedAt !== null,
    accumulatedMs: session.timerAccumulatedMs,
    startedAt: session.timerStartedAt?.toISOString() ?? null,
    perStorySeconds: session.perStorySeconds,
  };
}

function toStoryDto(story: NonNullable<SessionWithRelations['currentStory']>): StoryDto {
  return {
    id: story.id,
    position: story.position,
    title: story.title,
    status: story.status,
    priority: story.priority,
    externalKey: story.externalKey,
    externalUrl: story.externalUrl,
    finalEstimate: story.finalEstimate,
    description: story.description,
    labels: story.labels,
    assignee: story.assignee ? serializeUser(story.assignee) : null,
    finalizedBy: story.finalizedBy ? serializeUser(story.finalizedBy) : null,
    finalizedAt: story.finalizedAt?.toISOString() ?? null,
    votingStartedAt: story.votingStartedAt?.toISOString() ?? null,
    estimationDurationMs: story.estimationDurationMs,
    roundCount: story.rounds.length,
  };
}

function toStorySummary(story: SessionWithRelations['stories'][number]): StorySummaryDto {
  return {
    id: story.id,
    position: story.position,
    title: story.title,
    status: story.status,
    priority: story.priority,
    externalKey: story.externalKey,
    finalEstimate: story.finalEstimate,
  };
}

/**
 * The active round is the highest-numbered one. Earlier rounds are history:
 * a re-vote opens a new round instead of clearing the previous one, which is
 * what preserves "round 1 was 3/5/8/13, round 2 was 5/5/8/5".
 */
function activeRound(story: NonNullable<SessionWithRelations['currentStory']>) {
  return story.rounds.at(-1) ?? null;
}

export function buildSnapshot(
  session: SessionWithRelations,
  actor: Actor,
  now: Date = new Date(),
): SessionSnapshotDto {
  const authContext = toAuthContext(session, actor.id);

  const participantRows: ParticipantRow[] = session.participants.map((participant) => ({
    id: participant.id,
    role: participant.role,
    joinedAt: participant.joinedAt,
    lastSeenAt: participant.lastSeenAt,
    user: participant.user,
  }));

  const eligibleVoterCount = countEligibleVoters(participantRows, now);

  const story = session.currentStory;
  const current = story ? activeRound(story) : null;

  const votedUserIds = new Set(
    current?.state === RoundState.CLOSED
      ? []
      : (current?.votes.map((vote) => vote.userId) ?? []),
  );

  const participants: ParticipantDto[] = participantRows.map((participant) =>
    serializeParticipant(participant, votedUserIds, now),
  );

  const currentRound = current
    ? serializeRound(current as RoundRow, {
        viewerId: actor.id,
        anonymousVoting: session.anonymousVoting,
        eligibleVoterCount,
        scaleValues: session.scaleValues,
        now,
      })
    : null;

  // Everything except the active round, and only rounds that were revealed -
  // an abandoned round has nothing to show.
  const roundHistory =
    story?.rounds
      .filter((round) => round.id !== current?.id && round.revealedAt !== null)
      .map((round) =>
        serializeRoundHistory(round as RoundRow, session.anonymousVoting),
      ) ?? [];

  const phase = derivePhase({
    storyStatus: story?.status ?? StoryStatus.PENDING,
    roundState: current?.state ?? null,
    castVoteCount: current?.votes.length ?? 0,
    eligibleVoterCount,
  });

  const viewer: ViewerDto = {
    userId: actor.id,
    role: authContext.participantRole,
    isModerator: isSessionModerator(actor, authContext),
    canVote: canVote(actor, authContext),
    canManageStories: canManageStories(actor, authContext),
    canModerate: canModerateSession(actor, authContext),
  };

  return {
    session: toHeader(session),
    settings: toSettings(session),
    timer: toTimerState(session),
    participants,
    stories: session.stories.map(toStorySummary),
    currentStory: story ? toStoryDto(story) : null,
    currentRound,
    roundHistory,
    phase,
    viewer,
    // A host capability rather than a session setting: reactions ride the
    // notification itself, so a deployment that polls cannot deliver them.
    reactionsEnabled: reactionsSupported(),
    seq: session.eventSeq,
  };
}

/** Convenience: load and serialise in one step. */
export async function getSessionSnapshot(
  sessionId: string,
  actor: Actor,
): Promise<SessionSnapshotDto> {
  const session = await loadSessionRecord({ id: sessionId });
  return buildSnapshot(session, actor);
}

export type { SessionWithRelations };
export { USER_SELECT, ParticipantRole };
