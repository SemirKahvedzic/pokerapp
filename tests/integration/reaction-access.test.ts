import { describe, expect, it, vi } from 'vitest';

import { EstimationScaleType, SessionStatus } from '@/generated/prisma/enums';
import { ForbiddenError, NotFoundError } from '@/lib/api/errors';
import { prisma } from '@/lib/db';
import {
  completeSession,
  createSession,
  joinSession,
  sendReaction,
  startSession,
} from '@/lib/services/session.service';

import type * as Subscriber from '@/lib/realtime/subscriber';

import { makeUser } from './factories';

/**
 * Who may throw an emoji, and when.
 *
 * The interesting case is the session nobody has started yet. Voting and
 * moderation wait for `ACTIVE`, and reactions deliberately do not: people
 * gather in the room before the first story, and that wait is when a wave is
 * worth having. Everything else about the rule still holds - you have to be
 * in the room, and the room has to still exist.
 *
 * Nothing here asserts delivery: a reaction is carried by the notification
 * itself and never written down, so there is no row to read back. What is
 * pinned is the gate in front of it.
 */

/*
 * The suite runs in `poll` mode so no test holds an open LISTEN connection,
 * and in poll mode reactions are refused outright before authorization is
 * ever consulted. Only the transport answer is faked; the rule under test is
 * the real one.
 */
vi.mock('@/lib/realtime/subscriber', async (importOriginal) => ({
  ...(await importOriginal<typeof Subscriber>()),
  reactionsSupported: () => true,
}));

async function makeSession(moderatorId: string): Promise<string> {
  const created = await createSession(
    { id: moderatorId, globalRole: 'MEMBER', isGuest: false },
    {
      name: 'Before the first story',
      description: null,
      teamId: null,
      scaleType: EstimationScaleType.FIBONACCI,
      password: null,
      autoReveal: true,
      allowObservers: true,
      anonymousVoting: false,
      allowGuests: true,
      pushEstimates: false,
      view: 'TABLE',
      timerMode: 'COUNT_UP',
      perStorySeconds: null,
    },
  );
  return created.session.id;
}

describe('sending a reaction', () => {
  it('works in a session that has not started', async () => {
    const moderator = await makeUser();
    const voter = await makeUser();
    const sessionId = await makeSession(moderator.id);
    await joinSession(voter, { id: sessionId }, {});

    const before = await prisma.planningSession.findUniqueOrThrow({
      where: { id: sessionId },
      select: { status: true, eventSeq: true },
    });
    expect(before.status).toBe(SessionStatus.DRAFT);

    await expect(
      sendReaction(voter, sessionId, { emoji: '💩', toUserId: moderator.id }),
    ).resolves.toBeUndefined();

    // And it left no trace: no row, and the event sequence untouched, so a
    // reaction can never be mistaken for something worth replaying.
    const after = await prisma.planningSession.findUniqueOrThrow({
      where: { id: sessionId },
      select: { eventSeq: true },
    });
    expect(after.eventSeq).toBe(before.eventSeq);
  });

  it('still refuses somebody who is not in the room', async () => {
    const moderator = await makeUser();
    const outsider = await makeUser();
    const sessionId = await makeSession(moderator.id);

    await expect(
      sendReaction(outsider, sessionId, { emoji: '👏', toUserId: moderator.id }),
    ).rejects.toThrow(ForbiddenError);
  });

  it('still refuses one aimed at somebody who is not in the room', async () => {
    const moderator = await makeUser();
    const stranger = await makeUser();
    const sessionId = await makeSession(moderator.id);

    await expect(
      sendReaction(moderator, sessionId, { emoji: '👏', toUserId: stranger.id }),
    ).rejects.toThrow(NotFoundError);
  });

  it('stops once the session is finished', async () => {
    const moderator = await makeUser();
    const sessionId = await makeSession(moderator.id);
    await startSession(moderator, sessionId);
    await completeSession(moderator, sessionId);

    await expect(
      sendReaction(moderator, sessionId, { emoji: '👏', toUserId: moderator.id }),
    ).rejects.toThrow(ForbiddenError);
  });
});
