import { SessionEventType, StoryStatus } from '@/generated/prisma/enums';

import { ConflictError, ForbiddenError, NotFoundError } from '../api/errors';
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES } from '../audit/actions';
import { recordAudit } from '../audit/log';
import { canManageStories, canModerateSession, type Actor } from '../auth/permissions';
import { prisma, type PrismaTransaction } from '../db';
import { appendSessionEvent } from '../realtime/publisher';
import type { SessionSnapshotDto } from '../session/dto';
import { buildSnapshot, loadSessionRecord, toAuthContext } from '../session/snapshot';
import { withSessionLock } from '../session/transaction';
import type {
  CreateStoryInput,
  ReorderStoryInput,
  UpdateStoryInput,
} from '../validation/story';
import { ensureOpenRound } from './round';

/**
 * Story management.
 *
 * Ordering uses sparse fractional positions: a story dropped between two
 * others is written at the midpoint of their positions, so a drag touches one
 * row instead of renumbering the backlog. Positions are only rewritten when
 * repeated splits exhaust float precision, which the guard below detects.
 */

const POSITION_STEP = 1000;
/** Below this gap, repeated midpoint splits stop being representable. */
const MIN_POSITION_GAP = 0.0001;

async function requireStoryManagement(actor: Actor, sessionId: string) {
  const session = await loadSessionRecord({ id: sessionId });
  if (!canManageStories(actor, toAuthContext(session, actor.id))) {
    throw new ForbiddenError('Only the session moderator can manage the stories.');
  }
  return session;
}

async function nextPosition(tx: PrismaTransaction, sessionId: string): Promise<number> {
  const last = await tx.story.findFirst({
    where: { sessionId },
    orderBy: { position: 'desc' },
    select: { position: true },
  });
  return (last?.position ?? 0) + POSITION_STEP;
}

export async function createStory(
  actor: Actor,
  sessionId: string,
  input: CreateStoryInput,
): Promise<SessionSnapshotDto> {
  await requireStoryManagement(actor, sessionId);

  await withSessionLock(sessionId, async (tx) => {
    const story = await tx.story.create({
      data: {
        sessionId,
        position: await nextPosition(tx, sessionId),
        title: input.title,
        description: input.description ?? null,
        priority: input.priority,
        labels: input.labels,
        assigneeId: input.assigneeId ?? null,
        externalKey: input.externalKey ?? null,
        externalUrl: input.externalUrl ?? null,
      },
      select: { id: true, title: true },
    });

    // A session that had nothing to estimate now does: make it current so the
    // room is immediately usable rather than showing an empty table.
    const session = await tx.planningSession.findUniqueOrThrow({
      where: { id: sessionId },
      select: { currentStoryId: true },
    });

    if (session.currentStoryId === null) {
      await tx.planningSession.update({
        where: { id: sessionId },
        data: { currentStoryId: story.id },
      });
      await appendSessionEvent(tx, {
        sessionId,
        type: SessionEventType.STORY_CHANGED,
        actorId: actor.id,
        payload: { storyId: story.id },
      });
    }

    await recordAudit(tx, {
      actorId: actor.id,
      action: AUDIT_ACTIONS.STORY_CREATED,
      entityType: AUDIT_ENTITY_TYPES.STORY,
      entityId: story.id,
      sessionId,
      metadata: { title: story.title },
    });

    await appendSessionEvent(tx, {
      sessionId,
      type: SessionEventType.STORY_CREATED,
      actorId: actor.id,
      payload: { storyId: story.id, title: story.title },
    });
  });

  return buildSnapshot(await loadSessionRecord({ id: sessionId }), actor);
}

/** Bulk add - used by paste-a-backlog and by tracker imports. */
export async function createStories(
  actor: Actor,
  sessionId: string,
  inputs: readonly CreateStoryInput[],
  options: { source?: string; integrationId?: string } = {},
): Promise<{ created: number }> {
  await requireStoryManagement(actor, sessionId);

  return withSessionLock(sessionId, async (tx) => {
    let position = await nextPosition(tx, sessionId);
    const ids: string[] = [];

    for (const input of inputs) {
      // Skipping duplicates rather than failing the batch means re-importing
      // a Jira filter tops up the list instead of erroring.
      if (input.externalKey) {
        const existing = await tx.story.findFirst({
          where: { sessionId, externalKey: input.externalKey },
          select: { id: true },
        });
        if (existing) continue;
      }

      const story = await tx.story.create({
        data: {
          sessionId,
          position,
          title: input.title,
          description: input.description ?? null,
          priority: input.priority,
          labels: input.labels,
          assigneeId: input.assigneeId ?? null,
          externalKey: input.externalKey ?? null,
          externalUrl: input.externalUrl ?? null,
          // Remembered so the estimate can go back the way it came.
          integrationId: options.integrationId ?? null,
        },
        select: { id: true },
      });

      ids.push(story.id);
      position += POSITION_STEP;
    }

    if (ids.length > 0) {
      const session = await tx.planningSession.findUniqueOrThrow({
        where: { id: sessionId },
        select: { currentStoryId: true },
      });
      if (session.currentStoryId === null) {
        await tx.planningSession.update({
          where: { id: sessionId },
          data: { currentStoryId: ids[0] as string },
        });
      }

      await recordAudit(tx, {
        actorId: actor.id,
        action: options.source
          ? AUDIT_ACTIONS.STORY_IMPORTED
          : AUDIT_ACTIONS.STORY_CREATED,
        entityType: AUDIT_ENTITY_TYPES.SESSION,
        entityId: sessionId,
        sessionId,
        metadata: { count: ids.length, source: options.source ?? 'manual' },
      });

      await appendSessionEvent(tx, {
        sessionId,
        type: SessionEventType.STORIES_REORDERED,
        actorId: actor.id,
        payload: { storyIds: ids },
      });
    }

    return { created: ids.length };
  });
}

export async function updateStory(
  actor: Actor,
  storyId: string,
  input: UpdateStoryInput,
): Promise<SessionSnapshotDto> {
  const story = await prisma.story.findUnique({
    where: { id: storyId },
    select: { sessionId: true },
  });
  if (!story) throw new NotFoundError('That story could not be found.');

  await requireStoryManagement(actor, story.sessionId);

  await withSessionLock(story.sessionId, async (tx) => {
    await tx.story.update({
      where: { id: storyId },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.priority !== undefined ? { priority: input.priority } : {}),
        ...(input.labels !== undefined ? { labels: input.labels } : {}),
        ...(input.assigneeId !== undefined ? { assigneeId: input.assigneeId } : {}),
        ...(input.externalKey !== undefined ? { externalKey: input.externalKey } : {}),
        ...(input.externalUrl !== undefined ? { externalUrl: input.externalUrl } : {}),
      },
    });

    await recordAudit(tx, {
      actorId: actor.id,
      action: AUDIT_ACTIONS.STORY_UPDATED,
      entityType: AUDIT_ENTITY_TYPES.STORY,
      entityId: storyId,
      sessionId: story.sessionId,
      metadata: { changed: Object.keys(input) },
    });

    await appendSessionEvent(tx, {
      sessionId: story.sessionId,
      type: SessionEventType.STORY_UPDATED,
      actorId: actor.id,
      payload: { storyId },
    });
  });

  return buildSnapshot(await loadSessionRecord({ id: story.sessionId }), actor);
}

export async function deleteStory(actor: Actor, storyId: string): Promise<void> {
  const story = await prisma.story.findUnique({
    where: { id: storyId },
    select: { sessionId: true, title: true },
  });
  if (!story) throw new NotFoundError('That story could not be found.');

  await requireStoryManagement(actor, story.sessionId);

  await withSessionLock(story.sessionId, async (tx) => {
    const session = await tx.planningSession.findUniqueOrThrow({
      where: { id: story.sessionId },
      select: { currentStoryId: true },
    });

    // Clear the pointer first: the session's FK to the current story is
    // ON DELETE SET NULL, but doing it explicitly lets us emit the right
    // event and pick a sensible replacement.
    if (session.currentStoryId === storyId) {
      const replacement = await tx.story.findFirst({
        where: { sessionId: story.sessionId, id: { not: storyId } },
        orderBy: { position: 'asc' },
        select: { id: true },
      });

      await tx.planningSession.update({
        where: { id: story.sessionId },
        data: { currentStoryId: replacement?.id ?? null },
      });

      await appendSessionEvent(tx, {
        sessionId: story.sessionId,
        type: SessionEventType.STORY_CHANGED,
        actorId: actor.id,
        payload: { storyId: replacement?.id ?? null },
      });
    }

    await tx.story.delete({ where: { id: storyId } });

    await recordAudit(tx, {
      actorId: actor.id,
      action: AUDIT_ACTIONS.STORY_DELETED,
      entityType: AUDIT_ENTITY_TYPES.STORY,
      entityId: storyId,
      sessionId: story.sessionId,
      metadata: { title: story.title },
    });

    await appendSessionEvent(tx, {
      sessionId: story.sessionId,
      type: SessionEventType.STORY_DELETED,
      actorId: actor.id,
      payload: { storyId },
    });
  });
}

export async function duplicateStory(
  actor: Actor,
  storyId: string,
): Promise<SessionSnapshotDto> {
  const source = await prisma.story.findUnique({ where: { id: storyId } });
  if (!source) throw new NotFoundError('That story could not be found.');

  await requireStoryManagement(actor, source.sessionId);

  await withSessionLock(source.sessionId, async (tx) => {
    const copy = await tx.story.create({
      data: {
        sessionId: source.sessionId,
        position: await nextPosition(tx, source.sessionId),
        title: `${source.title} (copy)`,
        description: source.description,
        priority: source.priority,
        labels: source.labels,
        assigneeId: source.assigneeId,
        // External keys are unique per session and identify one real issue,
        // so a copy is a fresh local story rather than a second link to it.
        externalKey: null,
        externalUrl: null,
      },
      select: { id: true, title: true },
    });

    await appendSessionEvent(tx, {
      sessionId: source.sessionId,
      type: SessionEventType.STORY_CREATED,
      actorId: actor.id,
      payload: { storyId: copy.id, title: copy.title },
    });
  });

  return buildSnapshot(await loadSessionRecord({ id: source.sessionId }), actor);
}

/**
 * Move a story to a new index.
 *
 * The client sends the destination index it rendered, not a position: the
 * server recomputes the position from the authoritative order, so two people
 * dragging simultaneously cannot interleave into an inconsistent list.
 */
export async function reorderStory(
  actor: Actor,
  sessionId: string,
  input: ReorderStoryInput,
): Promise<SessionSnapshotDto> {
  await requireStoryManagement(actor, sessionId);

  await withSessionLock(sessionId, async (tx) => {
    const stories = await tx.story.findMany({
      where: { sessionId },
      orderBy: { position: 'asc' },
      select: { id: true, position: true },
    });

    const moving = stories.find((story) => story.id === input.storyId);
    if (!moving) throw new NotFoundError('That story is not in this session.');

    const without = stories.filter((story) => story.id !== input.storyId);
    const index = Math.min(input.toIndex, without.length);

    const before = index > 0 ? without[index - 1] : undefined;
    const after = index < without.length ? without[index] : undefined;

    let position: number;
    if (!before && !after) {
      position = POSITION_STEP;
    } else if (!before && after) {
      position = after.position - POSITION_STEP;
    } else if (before && !after) {
      position = before.position + POSITION_STEP;
    } else if (before && after) {
      position = (before.position + after.position) / 2;
    } else {
      position = POSITION_STEP;
    }

    const gapExhausted =
      before && after && Math.abs(after.position - before.position) < MIN_POSITION_GAP;

    if (gapExhausted) {
      // Rare: only after many repeated drops into the same gap. Spread every
      // story back out and place the moved one on the fresh grid.
      const reordered = [...without];
      reordered.splice(index, 0, moving);
      for (const [slot, story] of reordered.entries()) {
        await tx.story.update({
          where: { id: story.id },
          data: { position: (slot + 1) * POSITION_STEP },
        });
      }
    } else {
      await tx.story.update({ where: { id: input.storyId }, data: { position } });
    }

    const finalOrder = await tx.story.findMany({
      where: { sessionId },
      orderBy: { position: 'asc' },
      select: { id: true },
    });

    await recordAudit(tx, {
      actorId: actor.id,
      action: AUDIT_ACTIONS.STORY_REORDERED,
      entityType: AUDIT_ENTITY_TYPES.STORY,
      entityId: input.storyId,
      sessionId,
      metadata: { toIndex: index },
    });

    await appendSessionEvent(tx, {
      sessionId,
      type: SessionEventType.STORIES_REORDERED,
      actorId: actor.id,
      payload: { storyIds: finalOrder.map((story) => story.id) },
    });
  });

  return buildSnapshot(await loadSessionRecord({ id: sessionId }), actor);
}

// ---------------------------------------------------------------------------
// Navigation
// ---------------------------------------------------------------------------

export async function setCurrentStory(
  actor: Actor,
  sessionId: string,
  storyId: string | null,
): Promise<SessionSnapshotDto> {
  const session = await loadSessionRecord({ id: sessionId });
  if (!canModerateSession(actor, toAuthContext(session, actor.id))) {
    throw new ForbiddenError('Only the session moderator can change the current story.');
  }

  await withSessionLock(sessionId, async (tx) => {
    if (storyId !== null) {
      const story = await tx.story.findUnique({
        where: { id: storyId },
        select: { sessionId: true },
      });
      if (!story || story.sessionId !== sessionId) {
        throw new NotFoundError('That story is not in this session.');
      }
    }

    await tx.planningSession.update({
      where: { id: sessionId },
      data: { currentStoryId: storyId },
    });

    // Open the deck straight away so the room is ready to vote on arrival.
    if (storyId !== null) await ensureOpenRound(tx, storyId);

    await appendSessionEvent(tx, {
      sessionId,
      type: SessionEventType.STORY_CHANGED,
      actorId: actor.id,
      payload: { storyId },
    });
  });

  return buildSnapshot(await loadSessionRecord({ id: sessionId }), actor);
}

export type NavigationDirection = 'next' | 'previous';

/**
 * Step to the adjacent story in backlog order.
 *
 * Navigation is positional rather than status-aware so the moderator stays in
 * control: going back to re-discuss an estimated story is a normal thing to
 * want, and skipping over it would be surprising.
 */
export async function moveToAdjacentStory(
  actor: Actor,
  sessionId: string,
  direction: NavigationDirection,
): Promise<SessionSnapshotDto> {
  const session = await loadSessionRecord({ id: sessionId });
  if (!canModerateSession(actor, toAuthContext(session, actor.id))) {
    throw new ForbiddenError('Only the session moderator can change the current story.');
  }

  const stories = session.stories;
  if (stories.length === 0) {
    throw new ConflictError('There are no stories in this session yet.');
  }

  const currentIndex = stories.findIndex((story) => story.id === session.currentStoryId);
  const targetIndex =
    currentIndex === -1 ? 0 : direction === 'next' ? currentIndex + 1 : currentIndex - 1;

  const target = stories[targetIndex];
  if (!target) {
    throw new ConflictError(
      direction === 'next'
        ? 'This is the last story in the session.'
        : 'This is the first story in the session.',
    );
  }

  return setCurrentStory(actor, sessionId, target.id);
}

/** The next story nobody has estimated yet, used by "finish and move on". */
export async function findNextUnestimatedStory(
  sessionId: string,
  afterPosition: number,
): Promise<string | null> {
  const story = await prisma.story.findFirst({
    where: {
      sessionId,
      position: { gt: afterPosition },
      status: { notIn: [StoryStatus.ESTIMATED, StoryStatus.SKIPPED] },
    },
    orderBy: { position: 'asc' },
    select: { id: true },
  });
  return story?.id ?? null;
}
