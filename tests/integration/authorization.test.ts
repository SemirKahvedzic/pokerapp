import { describe, expect, it } from 'vitest';

import {
  EstimationScaleType,
  GlobalRole,
  ParticipantRole,
} from '@/generated/prisma/enums';
import { prisma } from '@/lib/db';
import {
  completeSession,
  createSession,
  deleteSession,
  joinSession,
  listSessionsForActor,
  startSession,
  updateSession,
} from '@/lib/services/session.service';
import { createStory, deleteStory, setCurrentStory } from '@/lib/services/story.service';
import { getSessionSnapshot } from '@/lib/session/snapshot';
import {
  finalizeEstimate,
  resetVotes,
  revealVotes,
  startRevote,
  submitVote,
} from '@/lib/services/vote.service';

import { makeUser, touchPresence } from './factories';

/**
 * The things a user must NOT be able to do.
 *
 * Each case here corresponds to a line in the security requirements: no
 * reading a session you never joined, no moderating one you do not run, no
 * voting on someone else's behalf, no editing a finished session.
 */

async function scenario() {
  const moderator = await makeUser({ name: 'Alex Johnson' });
  const developer = await makeUser({ name: 'Sarah Miller' });
  const outsider = await makeUser({ name: 'Nobody Atall' });
  const admin = await makeUser({ name: 'Admin User', globalRole: GlobalRole.ADMIN });

  const created = await createSession(moderator, {
    name: 'Sprint 42 Planning',
    description: null,
    teamId: null,
    scaleType: EstimationScaleType.FIBONACCI,
    password: null,
    autoReveal: false,
    allowObservers: true,
    anonymousVoting: false,
    allowGuests: true,
    pushEstimates: false,
    view: 'STANDARD',
    timerMode: 'COUNT_UP',
    perStorySeconds: null,
  });

  const sessionId = created.session.id;
  await joinSession(developer, { id: sessionId }, {});
  await touchPresence(sessionId, [moderator.id, developer.id]);

  await createStory(moderator, sessionId, {
    title: 'Implement password reset',
    description: null,
    priority: 'HIGH',
    labels: [],
  });
  await startSession(moderator, sessionId);

  return { moderator, developer, outsider, admin, sessionId };
}

describe('reading a session', () => {
  it('refuses someone who never joined', async () => {
    const { outsider, sessionId } = await scenario();
    await expect(getSessionSnapshot(sessionId, outsider)).resolves.toBeDefined();
    // The snapshot builder itself does not authorize; the service entry point
    // does. Confirm the guarded path refuses.
    const { getSnapshotForViewer } = await import('@/lib/services/session.service');
    await expect(getSnapshotForViewer(outsider, { id: sessionId })).rejects.toThrow(
      /join this session/i,
    );
  });

  it('allows an application admin to read any session', async () => {
    const { admin, sessionId } = await scenario();
    const { getSnapshotForViewer } = await import('@/lib/services/session.service');
    await expect(getSnapshotForViewer(admin, { id: sessionId })).resolves.toBeDefined();
  });
});

describe('moderation', () => {
  it('refuses a developer trying to reveal the votes', async () => {
    const { developer, sessionId } = await scenario();
    await submitVote(developer, sessionId, '5');
    await expect(revealVotes(developer, sessionId)).rejects.toThrow(
      /only the session moderator/i,
    );
  });

  it('refuses a developer trying to reset, re-vote or finalize', async () => {
    const { moderator, developer, sessionId } = await scenario();
    await submitVote(developer, sessionId, '5');
    await submitVote(moderator, sessionId, '8');

    await expect(resetVotes(developer, sessionId)).rejects.toThrow(/moderator/i);

    await revealVotes(moderator, sessionId);
    await expect(startRevote(developer, sessionId)).rejects.toThrow(/moderator/i);
    await expect(finalizeEstimate(developer, sessionId, '5')).rejects.toThrow(
      /moderator/i,
    );
  });

  it('refuses a developer trying to change the current story', async () => {
    const { developer, sessionId } = await scenario();
    const story = await prisma.story.findFirstOrThrow({ where: { sessionId } });
    await expect(setCurrentStory(developer, sessionId, story.id)).rejects.toThrow(
      /moderator/i,
    );
  });

  it('refuses an admin who is not in the room from seizing the controls', async () => {
    // Admins administer the product; they do not get to reveal votes in a
    // meeting they were never part of.
    const { admin, developer, sessionId } = await scenario();
    await submitVote(developer, sessionId, '5');
    await expect(revealVotes(admin, sessionId)).rejects.toThrow(/moderator/i);
  });
});

describe('voting', () => {
  it('refuses an outsider who never joined', async () => {
    const { outsider, sessionId } = await scenario();
    await expect(submitVote(outsider, sessionId, '5')).rejects.toThrow(/cannot vote/i);
  });

  it('refuses an observer', async () => {
    const { sessionId } = await scenario();
    const observer = await makeUser({ name: 'Priya Patel' });
    await joinSession(observer, { id: sessionId }, { role: ParticipantRole.OBSERVER });
    await expect(submitVote(observer, sessionId, '5')).rejects.toThrow(/observers/i);
  });

  it('refuses a card that is not on this session deck', async () => {
    const { developer, sessionId } = await scenario();
    // 7 is not a Fibonacci card; nor is an arbitrary injected string.
    await expect(submitVote(developer, sessionId, '7')).rejects.toThrow(/not part of/i);
    await expect(submitVote(developer, sessionId, '999999')).rejects.toThrow(
      /not part of/i,
    );
  });

  it('replaces a vote rather than stacking, so nobody can vote twice', async () => {
    const { developer, sessionId } = await scenario();
    await submitVote(developer, sessionId, '5');
    await submitVote(developer, sessionId, '8');

    const votes = await prisma.vote.findMany({ where: { userId: developer.id } });
    expect(votes).toHaveLength(1);
    expect(votes[0]?.value).toBe('8');
  });

  it('refuses a vote once the session is finished', async () => {
    const { moderator, developer, sessionId } = await scenario();
    await completeSession(moderator, sessionId);
    await expect(submitVote(developer, sessionId, '5')).rejects.toThrow(/cannot vote/i);
  });
});

describe('finished sessions are read-only', () => {
  it('refuses story edits and setting changes after completion', async () => {
    const { moderator, sessionId } = await scenario();
    const story = await prisma.story.findFirstOrThrow({ where: { sessionId } });

    await completeSession(moderator, sessionId);

    await expect(
      createStory(moderator, sessionId, {
        title: 'Too late',
        description: null,
        priority: 'LOW',
        labels: [],
      }),
    ).rejects.toThrow(/moderator/i);

    await expect(deleteStory(moderator, story.id)).rejects.toThrow(/moderator/i);
    await expect(
      updateSession(moderator, sessionId, { name: 'Renamed' }),
    ).rejects.toThrow(/moderator/i);
  });

  it('refuses a second completion', async () => {
    const { moderator, sessionId } = await scenario();
    await completeSession(moderator, sessionId);
    await expect(completeSession(moderator, sessionId)).rejects.toThrow(/moderator/i);
  });
});

describe('deleting a session', () => {
  it('refuses a participant who did not create it', async () => {
    const { developer, sessionId } = await scenario();
    await expect(deleteSession(developer, sessionId)).rejects.toThrow(/permission/i);
  });

  it('allows the creator', async () => {
    const { moderator, sessionId } = await scenario();
    await expect(deleteSession(moderator, sessionId)).resolves.toBeUndefined();
    expect(
      await prisma.planningSession.findUnique({ where: { id: sessionId } }),
    ).toBeNull();
  });

  it('allows an admin who never joined, and takes its contents with it', async () => {
    const { admin, sessionId } = await scenario();

    await expect(deleteSession(admin, sessionId)).resolves.toBeUndefined();

    expect(
      await prisma.planningSession.findUnique({ where: { id: sessionId } }),
    ).toBeNull();
    // Stories, rounds, votes and participants cascade with the session.
    expect(await prisma.story.count({ where: { sessionId } })).toBe(0);
    expect(await prisma.sessionParticipant.count({ where: { sessionId } })).toBe(0);
  });

  it('records who deleted it', async () => {
    const { admin, sessionId } = await scenario();
    await deleteSession(admin, sessionId);

    const entry = await prisma.auditLog.findFirst({
      where: { entityId: sessionId, action: 'session.deleted' },
    });
    expect(entry?.actorId).toBe(admin.id);
  });
});

describe('listing every session', () => {
  it('lets an admin see a session they never joined', async () => {
    const { admin, sessionId } = await scenario();

    const all = await listSessionsForActor(admin, {
      scope: 'all',
      page: 1,
      pageSize: 50,
    });
    expect(all.items.map((item) => item.id)).toContain(sessionId);

    // The default scope is still "what I took part in".
    const mine = await listSessionsForActor(admin, {
      scope: 'mine',
      page: 1,
      pageSize: 50,
    });
    expect(mine.items.map((item) => item.id)).not.toContain(sessionId);
  });

  it('refuses a member who asks for everything', async () => {
    const { developer } = await scenario();
    await expect(
      listSessionsForActor(developer, { scope: 'all', page: 1, pageSize: 50 }),
    ).rejects.toThrow(/administrators/i);
  });
});

describe('guests', () => {
  it('cannot create sessions or teams', async () => {
    const guest = await makeUser({ name: 'Guest', isGuest: true });
    const { createTeam } = await import('@/lib/services/team.service');

    await expect(
      createSession(guest, {
        name: 'Guest session',
        description: null,
        teamId: null,
        scaleType: EstimationScaleType.FIBONACCI,
        password: null,
        autoReveal: true,
        allowObservers: true,
        anonymousVoting: false,
        allowGuests: true,
        pushEstimates: false,
        view: 'STANDARD',
        timerMode: 'COUNT_UP',
        perStorySeconds: null,
      }),
    ).rejects.toThrow(/guests cannot/i);

    await expect(
      createTeam(guest, { name: 'Guest team', memberIds: [] }),
    ).rejects.toThrow(/guests cannot/i);
  });

  it('are refused when the session does not allow them', async () => {
    const moderator = await makeUser();
    const created = await createSession(moderator, {
      name: 'Internal only',
      description: null,
      teamId: null,
      scaleType: EstimationScaleType.FIBONACCI,
      password: null,
      autoReveal: true,
      allowObservers: true,
      anonymousVoting: false,
      allowGuests: false,
      pushEstimates: false,
      view: 'STANDARD',
      timerMode: 'COUNT_UP',
      perStorySeconds: null,
    });

    const guest = await makeUser({ name: 'Guest', isGuest: true });
    await expect(joinSession(guest, { id: created.session.id }, {})).rejects.toThrow(
      /signed-in team members/i,
    );
  });
});

describe('password protected sessions', () => {
  it('refuses a join without the password and accepts it with', async () => {
    const moderator = await makeUser();
    const created = await createSession(moderator, {
      name: 'Locked session',
      description: null,
      teamId: null,
      scaleType: EstimationScaleType.FIBONACCI,
      password: 'open-sesame',
      autoReveal: true,
      allowObservers: true,
      anonymousVoting: false,
      allowGuests: true,
      pushEstimates: false,
      view: 'STANDARD',
      timerMode: 'COUNT_UP',
      perStorySeconds: null,
    });

    const developer = await makeUser();
    const sessionId = created.session.id;

    await expect(joinSession(developer, { id: sessionId }, {})).rejects.toThrow(
      /password is not correct/i,
    );
    await expect(
      joinSession(developer, { id: sessionId }, { password: 'wrong' }),
    ).rejects.toThrow(/password is not correct/i);

    await expect(
      joinSession(developer, { id: sessionId }, { password: 'open-sesame' }),
    ).resolves.toBeDefined();
  });

  it('never exposes the password hash in a snapshot', async () => {
    const moderator = await makeUser();
    const created = await createSession(moderator, {
      name: 'Locked session',
      description: null,
      teamId: null,
      scaleType: EstimationScaleType.FIBONACCI,
      password: 'open-sesame',
      autoReveal: true,
      allowObservers: true,
      anonymousVoting: false,
      allowGuests: true,
      pushEstimates: false,
      view: 'STANDARD',
      timerMode: 'COUNT_UP',
      perStorySeconds: null,
    });

    const serialized = JSON.stringify(created);
    expect(serialized).not.toContain('open-sesame');
    expect(serialized).not.toContain('passwordHash');
    expect(created.settings.hasPassword).toBe(true);
  });
});
