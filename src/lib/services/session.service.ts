import { randomUUID } from 'node:crypto';

import {
  EstimationScaleType,
  ParticipantRole,
  SessionEventType,
  SessionStatus,
  StoryStatus,
  TimerMode,
} from '@/generated/prisma/enums';

import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../api/errors';
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES } from '../audit/actions';
import { recordAudit } from '../audit/log';
import { hashPassword, verifyPassword } from '../auth/password';
import {
  canCompleteSession,
  canCreateSession,
  canDeleteSession,
  canJoinSession,
  canModerateSession,
  canSendReaction,
  canStartSession,
  canUpdateSession,
  canViewSession,
  isAdmin,
  type Actor,
} from '../auth/permissions';
import { generateSessionCode } from '../auth/session-code';
import { prisma } from '../db';
import { resolveScaleValues } from '../estimation/scales';
import type { AuthenticatedActor } from '../api/actor';

import { appendSessionEvent, publishReaction } from '../realtime/publisher';
import { reactionsSupported } from '../realtime/subscriber';
import type { SessionSnapshotDto } from '../session/dto';
import {
  buildSnapshot,
  loadSessionRecord,
  toAuthContext,
  type SessionWithRelations,
} from '../session/snapshot';
import { canTransitionSession, isSessionLive } from '../session/state-machine';
import { withSessionLock } from '../session/transaction';
import type {
  CreateSessionInput,
  JoinSessionInput,
  ListSessionsQuery,
  UpdateSessionInput,
} from '../validation/session';
import { autoEstimateUnfinishedStories } from './auto-estimate';
import { ensureOpenRound } from './round';
import { computeSessionResult } from './session-result';

/**
 * Session lifecycle.
 *
 * Every mutation follows the same shape: authorize against a freshly loaded
 * session, take the session lock, re-check inside the lock, mutate, then
 * append the realtime event and the audit entry in the same transaction. If
 * anything throws, none of it happened.
 */

const MAX_CODE_ATTEMPTS = 8;

/** Codes are short, so collisions are rare but must still be handled. */
async function allocateSessionCode(): Promise<string> {
  for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt += 1) {
    const code = generateSessionCode();
    const existing = await prisma.planningSession.findUnique({
      where: { code },
      select: { id: true },
    });
    if (!existing) return code;
  }
  throw new ConflictError('Could not allocate a session code. Please try again.');
}

export async function createSession(
  actor: Actor,
  input: CreateSessionInput,
): Promise<SessionSnapshotDto> {
  if (!canCreateSession(actor)) {
    throw new ForbiddenError('Guests cannot create planning sessions.');
  }

  if (input.teamId) {
    const membership = await prisma.teamMember.findUnique({
      where: { teamId_userId: { teamId: input.teamId, userId: actor.id } },
      select: { id: true },
    });
    if (!membership) {
      throw new ForbiddenError('You can only create sessions for your own teams.');
    }
  }

  const scaleValues = resolveScaleValues(input.scaleType, input.customScaleValues ?? []);
  if (scaleValues.length === 0) {
    throw new BadRequestError('The estimation scale needs at least one card.');
  }

  const code = await allocateSessionCode();
  const passwordHash = input.password ? await hashPassword(input.password) : null;

  const created = await prisma.$transaction(async (tx) => {
    const session = await tx.planningSession.create({
      data: {
        code,
        name: input.name,
        description: input.description ?? null,
        teamId: input.teamId ?? null,
        createdById: actor.id,
        status: SessionStatus.DRAFT,
        scaleType: input.scaleType,
        scaleValues: [...scaleValues],
        passwordHash,
        autoReveal: input.autoReveal,
        allowObservers: input.allowObservers,
        anonymousVoting: input.anonymousVoting,
        allowGuests: input.allowGuests,
        pushEstimates: input.pushEstimates,
        view: input.view,
        timerMode: input.timerMode,
        perStorySeconds: input.perStorySeconds ?? null,
        // The creator is a moderator from the outset, so the room is usable
        // the moment it is opened.
        participants: {
          create: { userId: actor.id, role: ParticipantRole.MODERATOR },
        },
      },
      select: { id: true },
    });

    await recordAudit(tx, {
      actorId: actor.id,
      action: AUDIT_ACTIONS.SESSION_CREATED,
      entityType: AUDIT_ENTITY_TYPES.SESSION,
      entityId: session.id,
      sessionId: session.id,
      metadata: {
        name: input.name,
        scaleType: input.scaleType,
        hasPassword: !!passwordHash,
      },
    });

    return session;
  });

  const record = await loadSessionRecord({ id: created.id });
  return buildSnapshot(record, actor);
}

/**
 * Resolve which role a joiner gets.
 *
 * Explicitly requesting observer is always honoured. Otherwise people vote,
 * unless the session only allows observers.
 */
function resolveJoinRole(
  session: SessionWithRelations,
  requested: ParticipantRole | undefined,
): ParticipantRole {
  if (requested === ParticipantRole.OBSERVER) {
    if (!session.allowObservers) {
      throw new ForbiddenError('This session does not allow observers.');
    }
    return ParticipantRole.OBSERVER;
  }
  return ParticipantRole.VOTER;
}

export async function joinSession(
  actor: Actor,
  identifier: { id: string } | { code: string },
  input: JoinSessionInput,
): Promise<SessionSnapshotDto> {
  const session = await loadSessionRecord(identifier);
  const authContext = toAuthContext(session, actor.id);

  const existing = session.participants.find((entry) => entry.userId === actor.id);

  if (!existing) {
    if (!canJoinSession(actor, authContext)) {
      throw new ConflictError(
        'This planning session is no longer accepting participants.',
      );
    }
    if (actor.isGuest && !session.allowGuests) {
      throw new ForbiddenError('This session is open to signed-in team members only.');
    }
    if (session.passwordHash !== null) {
      const supplied = input.password ?? '';
      const matches = await verifyPassword(session.passwordHash, supplied);
      if (!matches) {
        throw new ForbiddenError('That session password is not correct.');
      }
    }
  }

  const role = existing?.role ?? resolveJoinRole(session, input.role);

  await withSessionLock(session.id, async (tx) => {
    const participant = await tx.sessionParticipant.upsert({
      where: { sessionId_userId: { sessionId: session.id, userId: actor.id } },
      // Rejoining after a disconnect clears leftAt rather than creating a
      // duplicate participant.
      update: { leftAt: null, lastSeenAt: new Date() },
      create: { sessionId: session.id, userId: actor.id, role },
      select: { id: true, role: true },
    });

    // Only announce a genuinely new arrival; a refresh is not an event.
    if (!existing) {
      await appendSessionEvent(tx, {
        sessionId: session.id,
        type: SessionEventType.USER_JOINED,
        actorId: actor.id,
        payload: { userId: actor.id, name: actorName(actor), role: participant.role },
      });

      await recordAudit(tx, {
        actorId: actor.id,
        action: AUDIT_ACTIONS.SESSION_JOINED,
        entityType: AUDIT_ENTITY_TYPES.SESSION,
        entityId: session.id,
        sessionId: session.id,
        metadata: { role: participant.role, isGuest: actor.isGuest },
      });
    }
  });

  const refreshed = await loadSessionRecord({ id: session.id });
  return buildSnapshot(refreshed, actor);
}

/** Actors carry a name on the authenticated variant; fall back defensively. */
function actorName(actor: Actor & { name?: string }): string {
  return actor.name ?? 'Someone';
}

export async function leaveSession(actor: Actor, sessionId: string): Promise<void> {
  await withSessionLock(sessionId, async (tx) => {
    const participant = await tx.sessionParticipant.findUnique({
      where: { sessionId_userId: { sessionId, userId: actor.id } },
      select: { id: true, leftAt: true },
    });

    if (!participant || participant.leftAt !== null) return;

    await tx.sessionParticipant.update({
      where: { id: participant.id },
      data: { leftAt: new Date() },
    });

    await appendSessionEvent(tx, {
      sessionId,
      type: SessionEventType.USER_LEFT,
      actorId: actor.id,
      payload: { userId: actor.id },
    });

    await recordAudit(tx, {
      actorId: actor.id,
      action: AUDIT_ACTIONS.SESSION_LEFT,
      entityType: AUDIT_ENTITY_TYPES.SESSION,
      entityId: sessionId,
      sessionId,
    });
  });
}

/**
 * Presence heartbeat.
 *
 * Deliberately outside the session lock and without an event of its own for
 * every beat: with eight people in a room this fires roughly once a second,
 * and serialising that would add pointless contention. An event is emitted
 * only when the participant was actually considered away, which is the only
 * case where anyone's screen needs to change.
 */
export async function recordHeartbeat(
  actor: Actor,
  sessionId: string,
): Promise<{ seq: number }> {
  const participant = await prisma.sessionParticipant.findUnique({
    where: { sessionId_userId: { sessionId, userId: actor.id } },
    select: { id: true, lastSeenAt: true, leftAt: true },
  });

  if (!participant) {
    throw new NotFoundError('You are not part of this session.');
  }

  const now = new Date();
  const wasAway =
    participant.leftAt !== null ||
    now.getTime() - participant.lastSeenAt.getTime() > 25_000;

  await prisma.sessionParticipant.update({
    where: { id: participant.id },
    data: { lastSeenAt: now, leftAt: null },
  });

  if (!wasAway) {
    const session = await prisma.planningSession.findUnique({
      where: { id: sessionId },
      select: { eventSeq: true },
    });
    return { seq: session?.eventSeq ?? 0 };
  }

  const seq = await withSessionLock(sessionId, (tx) =>
    appendSessionEvent(tx, {
      sessionId,
      type: SessionEventType.PRESENCE_UPDATED,
      actorId: actor.id,
      payload: { userId: actor.id, lastSeenAt: now.toISOString() },
    }),
  );

  return { seq };
}

export async function startSession(
  actor: Actor,
  sessionId: string,
): Promise<SessionSnapshotDto> {
  const session = await loadSessionRecord({ id: sessionId });
  if (!canStartSession(actor, toAuthContext(session, actor.id))) {
    throw new ForbiddenError('Only the session moderator can start this session.');
  }

  await withSessionLock(sessionId, async (tx) => {
    // Re-read inside the lock: another moderator may have started it already.
    const current = await tx.planningSession.findUniqueOrThrow({
      where: { id: sessionId },
      select: { status: true, currentStoryId: true },
    });

    if (current.status !== SessionStatus.DRAFT) {
      throw new ConflictError('This session has already been started.');
    }

    // Open on the first story so the room is never empty on arrival.
    const firstStory =
      current.currentStoryId === null
        ? await tx.story.findFirst({
            where: { sessionId, status: StoryStatus.PENDING },
            orderBy: { position: 'asc' },
            select: { id: true },
          })
        : null;

    await tx.planningSession.update({
      where: { id: sessionId },
      data: {
        status: SessionStatus.ACTIVE,
        startedAt: new Date(),
        ...(firstStory ? { currentStoryId: firstStory.id } : {}),
      },
    });

    // Open a round for whatever story the room lands on. Without this the
    // session starts in the WAITING phase with no round, and the deck stays
    // disabled - while the vote that would have created the round is exactly
    // what is disabled. The room is votable the moment it opens.
    const openOn = firstStory?.id ?? current.currentStoryId;
    if (openOn) await ensureOpenRound(tx, openOn);

    await appendSessionEvent(tx, {
      sessionId,
      type: SessionEventType.SESSION_STARTED,
      actorId: actor.id,
      payload: {},
    });

    if (firstStory) {
      await appendSessionEvent(tx, {
        sessionId,
        type: SessionEventType.STORY_CHANGED,
        actorId: actor.id,
        payload: { storyId: firstStory.id },
      });
    }

    await recordAudit(tx, {
      actorId: actor.id,
      action: AUDIT_ACTIONS.SESSION_STARTED,
      entityType: AUDIT_ENTITY_TYPES.SESSION,
      entityId: sessionId,
      sessionId,
    });
  });

  return buildSnapshot(await loadSessionRecord({ id: sessionId }), actor);
}

export async function updateSession(
  actor: Actor,
  sessionId: string,
  input: UpdateSessionInput,
): Promise<SessionSnapshotDto> {
  const session = await loadSessionRecord({ id: sessionId });
  if (!canUpdateSession(actor, toAuthContext(session, actor.id))) {
    throw new ForbiddenError('Only the session moderator can change these settings.');
  }

  const scaleType = input.scaleType ?? session.scaleType;
  let scaleValues: string[] | undefined;

  if (input.scaleType !== undefined || input.customScaleValues !== undefined) {
    const resolved = resolveScaleValues(
      scaleType,
      input.customScaleValues ??
        (scaleType === EstimationScaleType.CUSTOM ? session.scaleValues : []),
    );
    if (resolved.length === 0) {
      throw new BadRequestError('The estimation scale needs at least one card.');
    }
    scaleValues = [...resolved];
  }

  // Changing the deck mid-round would leave already-cast votes referring to
  // cards that no longer exist.
  if (scaleValues && (await hasVotesInProgress(sessionId))) {
    throw new ConflictError(
      'Finish or reset the current round before changing the estimation scale.',
    );
  }

  const passwordHash =
    input.password === undefined
      ? undefined
      : input.password === null
        ? null
        : await hashPassword(input.password);

  await withSessionLock(sessionId, async (tx) => {
    await tx.planningSession.update({
      where: { id: sessionId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.scaleType !== undefined ? { scaleType: input.scaleType } : {}),
        ...(scaleValues !== undefined ? { scaleValues } : {}),
        ...(input.autoReveal !== undefined ? { autoReveal: input.autoReveal } : {}),
        ...(input.allowObservers !== undefined
          ? { allowObservers: input.allowObservers }
          : {}),
        ...(input.pushEstimates !== undefined
          ? { pushEstimates: input.pushEstimates }
          : {}),
        ...(input.view !== undefined ? { view: input.view } : {}),
        ...(input.anonymousVoting !== undefined
          ? { anonymousVoting: input.anonymousVoting }
          : {}),
        ...(input.allowGuests !== undefined ? { allowGuests: input.allowGuests } : {}),
        ...(input.timerMode !== undefined ? { timerMode: input.timerMode } : {}),
        ...(input.perStorySeconds !== undefined
          ? { perStorySeconds: input.perStorySeconds }
          : {}),
        ...(passwordHash !== undefined ? { passwordHash } : {}),
      },
    });

    await appendSessionEvent(tx, {
      sessionId,
      type: SessionEventType.SETTINGS_UPDATED,
      actorId: actor.id,
      payload: {},
    });

    await recordAudit(tx, {
      actorId: actor.id,
      action: AUDIT_ACTIONS.SESSION_UPDATED,
      entityType: AUDIT_ENTITY_TYPES.SESSION,
      entityId: sessionId,
      sessionId,
      // Field names only - never the new password.
      metadata: { changed: Object.keys(input).filter((key) => key !== 'password') },
    });
  });

  return buildSnapshot(await loadSessionRecord({ id: sessionId }), actor);
}

async function hasVotesInProgress(sessionId: string): Promise<boolean> {
  const count = await prisma.vote.count({
    where: { round: { story: { sessionId }, state: 'VOTING' } },
  });
  return count > 0;
}

export async function updateTimer(
  actor: Actor,
  sessionId: string,
  action: 'start' | 'pause' | 'reset',
): Promise<SessionSnapshotDto> {
  const session = await loadSessionRecord({ id: sessionId });
  if (!canModerateSession(actor, toAuthContext(session, actor.id))) {
    throw new ForbiddenError('Only the session moderator can control the timer.');
  }
  if (session.timerMode === TimerMode.NONE) {
    throw new ConflictError('The timer is turned off for this session.');
  }

  await withSessionLock(sessionId, async (tx) => {
    const current = await tx.planningSession.findUniqueOrThrow({
      where: { id: sessionId },
      select: { timerStartedAt: true, timerAccumulatedMs: true },
    });

    const now = new Date();
    // Elapsed time is banked on pause rather than tracked with a ticking
    // counter, so the value survives restarts and every client can render it
    // from `accumulated + (now - startedAt)`.
    const banked =
      current.timerStartedAt === null
        ? current.timerAccumulatedMs
        : current.timerAccumulatedMs + (now.getTime() - current.timerStartedAt.getTime());

    const next =
      action === 'start'
        ? { timerStartedAt: now, timerAccumulatedMs: current.timerAccumulatedMs }
        : action === 'pause'
          ? { timerStartedAt: null, timerAccumulatedMs: banked }
          : { timerStartedAt: null, timerAccumulatedMs: 0 };

    await tx.planningSession.update({ where: { id: sessionId }, data: next });

    await appendSessionEvent(tx, {
      sessionId,
      type: SessionEventType.TIMER_UPDATED,
      actorId: actor.id,
      payload: {
        running: next.timerStartedAt !== null,
        accumulatedMs: next.timerAccumulatedMs,
        startedAt: next.timerStartedAt?.toISOString() ?? null,
      },
    });
  });

  return buildSnapshot(await loadSessionRecord({ id: sessionId }), actor);
}

/**
 * Send a reaction to the room.
 *
 * Nothing is written down - see `publishReaction`. The session is loaded only
 * to answer two questions: may this person react, and is the person they are
 * aiming at actually at the table. The second matters because an emoji
 * carrying a name and a target is the one thing here that could be aimed at
 * somebody who is not in the room to see it.
 */
export async function sendReaction(
  actor: AuthenticatedActor,
  sessionId: string,
  input: { emoji: string; toUserId: string | null; id?: string },
): Promise<void> {
  if (!reactionsSupported()) {
    throw new ConflictError(
      'Reactions are unavailable on this deployment: they need a direct ' +
        'database connection, and this instance is polling for updates.',
    );
  }

  const session = await loadSessionRecord({ id: sessionId });
  if (!canSendReaction(actor, toAuthContext(session, actor.id))) {
    throw new ForbiddenError('Only someone in this session can react.');
  }

  if (
    input.toUserId !== null &&
    !session.participants.some((participant) => participant.userId === input.toUserId)
  ) {
    throw new NotFoundError('That person is not in this session.');
  }

  await publishReaction(prisma, {
    sessionId,
    reaction: {
      // The sender's id when they supplied one - it is theirs to choose,
      // because the only thing it identifies is one animation on a screen.
      id: input.id ?? randomUUID(),
      emoji: input.emoji,
      fromUserId: actor.id,
      fromName: actor.name,
      toUserId: input.toUserId,
      sentAt: new Date().toISOString(),
    },
  });
}

export async function completeSession(
  actor: Actor,
  sessionId: string,
): Promise<SessionSnapshotDto> {
  const session = await loadSessionRecord({ id: sessionId });
  if (!canCompleteSession(actor, toAuthContext(session, actor.id))) {
    throw new ForbiddenError('Only the session moderator can finish this session.');
  }

  await withSessionLock(sessionId, async (tx) => {
    const current = await tx.planningSession.findUniqueOrThrow({
      where: { id: sessionId },
      select: { status: true },
    });

    if (!canTransitionSession(current.status, SessionStatus.COMPLETED)) {
      throw new ConflictError('This session has already finished.');
    }

    const completedAt = new Date();

    await tx.planningSession.update({
      where: { id: sessionId },
      data: {
        status: SessionStatus.COMPLETED,
        completedAt,
        // Stop the clock so the recorded duration is the real meeting length.
        timerStartedAt: null,
      },
    });

    // Before the totals are frozen: a story that was revealed and then
    // left behind takes the card its votes point at, so it is counted
    // rather than silently dropped out of every number on the summary.
    await autoEstimateUnfinishedStories(tx, sessionId, actor.id, completedAt);

    await computeSessionResult(tx, sessionId, completedAt);

    await appendSessionEvent(tx, {
      sessionId,
      type: SessionEventType.SESSION_COMPLETED,
      actorId: actor.id,
      payload: {},
    });

    await recordAudit(tx, {
      actorId: actor.id,
      action: AUDIT_ACTIONS.SESSION_COMPLETED,
      entityType: AUDIT_ENTITY_TYPES.SESSION,
      entityId: sessionId,
      sessionId,
    });
  });

  return buildSnapshot(await loadSessionRecord({ id: sessionId }), actor);
}

export async function cancelSession(actor: Actor, sessionId: string): Promise<void> {
  const session = await loadSessionRecord({ id: sessionId });
  const authContext = toAuthContext(session, actor.id);

  if (!canDeleteSession(actor, authContext)) {
    throw new ForbiddenError("You don't have permission to cancel this session.");
  }
  if (!isSessionLive(session.status) && session.status !== SessionStatus.DRAFT) {
    throw new ConflictError('This session is already finished.');
  }

  await withSessionLock(sessionId, async (tx) => {
    await tx.planningSession.update({
      where: { id: sessionId },
      data: { status: SessionStatus.CANCELLED, timerStartedAt: null },
    });

    await appendSessionEvent(tx, {
      sessionId,
      type: SessionEventType.SESSION_COMPLETED,
      actorId: actor.id,
      payload: {},
    });

    await recordAudit(tx, {
      actorId: actor.id,
      action: AUDIT_ACTIONS.SESSION_CANCELLED,
      entityType: AUDIT_ENTITY_TYPES.SESSION,
      entityId: sessionId,
      sessionId,
    });
  });
}

export async function deleteSession(actor: Actor, sessionId: string): Promise<void> {
  const session = await loadSessionRecord({ id: sessionId });
  if (!canDeleteSession(actor, toAuthContext(session, actor.id))) {
    throw new ForbiddenError("You don't have permission to delete this session.");
  }

  await prisma.$transaction(async (tx) => {
    await recordAudit(tx, {
      actorId: actor.id,
      action: AUDIT_ACTIONS.SESSION_DELETED,
      entityType: AUDIT_ENTITY_TYPES.SESSION,
      entityId: sessionId,
      metadata: { name: session.name, code: session.code },
    });
    // Stories, rounds, votes, participants and events cascade.
    await tx.planningSession.delete({ where: { id: sessionId } });
  });
}

export async function getSnapshotForViewer(
  actor: Actor,
  identifier: { id: string } | { code: string },
): Promise<SessionSnapshotDto> {
  const session = await loadSessionRecord(identifier);
  if (!canViewSession(actor, toAuthContext(session, actor.id))) {
    throw new ForbiddenError('Join this session to see what is happening in it.');
  }
  return buildSnapshot(session, actor);
}

// ---------------------------------------------------------------------------
// Listing
// ---------------------------------------------------------------------------

export interface SessionListItem {
  id: string;
  code: string;
  name: string;
  status: SessionStatus;
  team: { id: string; name: string } | null;
  createdBy: { id: string; name: string };
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  storyCount: number;
  estimatedCount: number;
  participantCount: number;
  durationMs: number | null;
}

export async function listSessionsForActor(
  actor: Actor,
  query: ListSessionsQuery,
): Promise<{ items: SessionListItem[]; total: number; page: number; pageSize: number }> {
  // Visibility: sessions you created, or sessions you took part in. An admin
  // may ask for the whole table instead - that is the only way the admin
  // housekeeping screen can see a session nobody invited them to.
  if (query.scope === 'all' && !isAdmin(actor)) {
    throw new ForbiddenError('Only administrators can list every session.');
  }

  const visibility =
    query.scope === 'all'
      ? {}
      : {
          OR: [
            { createdById: actor.id },
            { participants: { some: { userId: actor.id } } },
          ],
        };

  const where = {
    AND: [
      visibility,
      ...(query.status ? [{ status: query.status }] : []),
      ...(query.teamId ? [{ teamId: query.teamId }] : []),
      ...(query.search
        ? [
            {
              OR: [
                { name: { contains: query.search, mode: 'insensitive' as const } },
                { code: { contains: query.search.toUpperCase() } },
              ],
            },
          ]
        : []),
    ],
  };

  const [total, records] = await Promise.all([
    prisma.planningSession.count({ where }),
    prisma.planningSession.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
      select: {
        id: true,
        code: true,
        name: true,
        status: true,
        createdAt: true,
        startedAt: true,
        completedAt: true,
        team: { select: { id: true, name: true } },
        createdBy: { select: { id: true, name: true } },
        result: { select: { durationMs: true, estimatedStories: true } },
        _count: { select: { stories: true, participants: true } },
        stories: {
          where: { status: StoryStatus.ESTIMATED },
          select: { id: true },
        },
      },
    }),
  ]);

  return {
    total,
    page: query.page,
    pageSize: query.pageSize,
    items: records.map((record) => ({
      id: record.id,
      code: record.code,
      name: record.name,
      status: record.status,
      team: record.team,
      createdBy: record.createdBy,
      createdAt: record.createdAt.toISOString(),
      startedAt: record.startedAt?.toISOString() ?? null,
      completedAt: record.completedAt?.toISOString() ?? null,
      storyCount: record._count.stories,
      estimatedCount: record.result?.estimatedStories ?? record.stories.length,
      participantCount: record._count.participants,
      durationMs:
        record.result?.durationMs ??
        (record.startedAt
          ? (record.completedAt ?? new Date()).getTime() - record.startedAt.getTime()
          : null),
    })),
  };
}
