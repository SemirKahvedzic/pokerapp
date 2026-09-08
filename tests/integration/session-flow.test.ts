import { describe, expect, it } from 'vitest';

import {
  EstimationScaleType,
  ParticipantRole,
  SessionEventType,
  SessionStatus,
  StoryStatus,
} from '@/generated/prisma/enums';
import { prisma } from '@/lib/db';
import {
  completeSession,
  createSession,
  joinSession,
  startSession,
} from '@/lib/services/session.service';
import {
  createStory,
  moveToAdjacentStory,
  setCurrentStory,
} from '@/lib/services/story.service';
import {
  finalizeEstimate,
  resetVotes,
  revealVotes,
  startRevote,
  skipStory,
  submitVote,
} from '@/lib/services/vote.service';
import { ESTIMATION_PHASES } from '@/lib/session/state-machine';

import { goOffline, makeTeam, makeUser, readEvents, touchPresence } from './factories';

/**
 * The full planning session, end to end, against a real database.
 *
 * This is the test that has to keep passing: it walks the exact path a team
 * takes in a real meeting and asserts the promises the product makes at each
 * step - above all that nobody can see a vote before the reveal.
 */

async function setupSession(
  overrides: { autoReveal?: boolean; anonymous?: boolean } = {},
) {
  const scrumMaster = await makeUser({ name: 'Alex Johnson' });
  const developer = await makeUser({ name: 'Sarah Miller' });
  const backend = await makeUser({ name: 'Michael Brown' });
  const team = await makeTeam(scrumMaster, [developer, backend]);

  const created = await createSession(scrumMaster, {
    name: 'Sprint 42 Planning',
    description: null,
    teamId: team.id,
    scaleType: EstimationScaleType.FIBONACCI,
    password: null,
    autoReveal: overrides.autoReveal ?? false,
    allowObservers: true,
    anonymousVoting: overrides.anonymous ?? false,
    allowGuests: true,
    pushEstimates: false,
    view: 'STANDARD',
    timerMode: 'COUNT_UP',
    perStorySeconds: null,
  });

  const sessionId = created.session.id;

  await joinSession(developer, { id: sessionId }, {});
  await joinSession(backend, { id: sessionId }, {});
  await touchPresence(sessionId, [scrumMaster.id, developer.id, backend.id]);

  return { scrumMaster, developer, backend, team, sessionId };
}

describe('a complete planning session', () => {
  it('walks create -> join -> add story -> vote -> reveal -> finalize -> next -> finish', async () => {
    const { scrumMaster, developer, backend, sessionId } = await setupSession();

    // --- stories ---------------------------------------------------------
    await createStory(scrumMaster, sessionId, {
      title: 'Implement password reset flow',
      description: 'Users can request a reset email and choose a new password.',
      priority: 'HIGH',
      labels: ['authentication'],
    });
    await createStory(scrumMaster, sessionId, {
      title: 'Add payment validation',
      description: null,
      priority: 'MEDIUM',
      labels: [],
    });

    let snapshot = await startSession(scrumMaster, sessionId);
    expect(snapshot.session.status).toBe(SessionStatus.ACTIVE);
    expect(snapshot.stories).toHaveLength(2);
    expect(snapshot.currentStory?.title).toBe('Implement password reset flow');

    // --- voting, still hidden -------------------------------------------
    await submitVote(developer, sessionId, '5');
    await submitVote(backend, sessionId, '8');

    const midVote = await import('@/lib/session/snapshot').then((m) =>
      m.getSessionSnapshot(sessionId, developer),
    );
    expect(midVote.phase).toBe(ESTIMATION_PHASES.VOTING);
    expect(midVote.currentRound?.voteCount).toBe(2);
    expect(midVote.currentRound?.eligibleVoterCount).toBe(3);
    // Sarah can see her own card and nobody else's.
    expect(midVote.currentRound?.myVote).toBe('5');
    expect(midVote.currentRound?.votes).toBeNull();
    expect(JSON.stringify(midVote.currentRound)).not.toContain('"8"');

    await submitVote(scrumMaster, sessionId, '5');

    const everyoneVoted = await import('@/lib/session/snapshot').then((m) =>
      m.getSessionSnapshot(sessionId, backend),
    );
    expect(everyoneVoted.phase).toBe(ESTIMATION_PHASES.READY_TO_REVEAL);
    // Still hidden - "everyone voted" is not "everyone can see".
    expect(everyoneVoted.currentRound?.votes).toBeNull();

    // --- reveal ----------------------------------------------------------
    snapshot = await revealVotes(scrumMaster, sessionId);
    expect(snapshot.phase).toBe(ESTIMATION_PHASES.REVEALED);
    expect(snapshot.currentRound?.votes).toHaveLength(3);
    expect(snapshot.currentRound?.statistics?.average).toBe(6);
    expect(snapshot.currentRound?.statistics?.median).toBe(5);
    expect(snapshot.currentRound?.statistics?.consensus).toBe(false);
    expect(snapshot.currentRound?.suggestedEstimate).toBe('5');

    // --- finalize --------------------------------------------------------
    snapshot = await finalizeEstimate(scrumMaster, sessionId, '5');
    expect(snapshot.phase).toBe(ESTIMATION_PHASES.FINALIZED);
    expect(snapshot.currentStory?.finalEstimate).toBe('5');
    expect(snapshot.currentStory?.finalizedBy?.id).toBe(scrumMaster.id);
    expect(snapshot.currentStory?.estimationDurationMs).toBeGreaterThanOrEqual(0);

    // --- next story ------------------------------------------------------
    snapshot = await moveToAdjacentStory(scrumMaster, sessionId, 'next');
    expect(snapshot.currentStory?.title).toBe('Add payment validation');
    // A fresh story starts with an open, empty round.
    expect(snapshot.currentRound?.voteCount).toBe(0);
    expect(snapshot.currentRound?.roundNumber).toBe(1);

    await submitVote(developer, sessionId, '3');
    await submitVote(backend, sessionId, '3');
    await submitVote(scrumMaster, sessionId, '3');
    await revealVotes(scrumMaster, sessionId);

    snapshot = await finalizeEstimate(scrumMaster, sessionId, '3');
    expect(snapshot.currentRound?.statistics?.consensus).toBe(true);

    // --- finish ----------------------------------------------------------
    snapshot = await completeSession(scrumMaster, sessionId);
    expect(snapshot.session.status).toBe(SessionStatus.COMPLETED);

    const result = await prisma.sessionResult.findUniqueOrThrow({ where: { sessionId } });
    expect(result.totalStories).toBe(2);
    expect(result.estimatedStories).toBe(2);
    expect(result.skippedStories).toBe(0);
    expect(result.averageEstimate).toBe(4); // (5 + 3) / 2
    expect(result.consensusRate).toBe(0.5); // one of two rounds was unanimous
    expect(result.participantCount).toBe(3);
  });

  it('records every event in order with a gap-free sequence', async () => {
    const { scrumMaster, developer, sessionId } = await setupSession();

    await createStory(scrumMaster, sessionId, {
      title: 'Improve search',
      description: null,
      priority: 'MEDIUM',
      labels: [],
    });
    await startSession(scrumMaster, sessionId);
    await submitVote(developer, sessionId, '2');

    const events = await readEvents(sessionId);
    const sequences = events.map((event) => event.seq);

    // Gap-free and strictly increasing: this is what lets an SSE client
    // resume from a cursor and know it missed nothing.
    expect(sequences).toEqual(Array.from({ length: sequences.length }, (_, i) => i + 1));

    expect(events.map((event) => event.type)).toEqual(
      expect.arrayContaining([
        SessionEventType.USER_JOINED,
        SessionEventType.STORY_CREATED,
        SessionEventType.SESSION_STARTED,
        SessionEventType.VOTE_SUBMITTED,
      ]),
    );
  });

  it('never writes a vote value into the replayable event log', async () => {
    const { scrumMaster, developer, sessionId } = await setupSession();
    await createStory(scrumMaster, sessionId, {
      title: 'Create notification centre',
      description: null,
      priority: 'MEDIUM',
      labels: [],
    });
    await startSession(scrumMaster, sessionId);
    await submitVote(developer, sessionId, '13');

    const events = await readEvents(sessionId);
    const voteEvent = events.find(
      (event) => event.type === SessionEventType.VOTE_SUBMITTED,
    );

    expect(voteEvent).toBeDefined();
    expect(JSON.stringify(voteEvent?.payload)).not.toContain('13');
    expect(voteEvent?.payload).toMatchObject({ userId: developer.id, voteCount: 1 });

    // Nor into the audit trail, which outlives the reveal.
    const auditEntries = await prisma.auditLog.findMany({ where: { sessionId } });
    expect(JSON.stringify(auditEntries)).not.toContain('"13"');
  });
});

describe('starting a session', () => {
  it('opens a voting round immediately, so the deck is live on arrival', async () => {
    // Regression: the session used to start in the WAITING phase with no
    // round. The UI disables the deck in WAITING, and the vote that would
    // have created the round was exactly what was disabled - a deadlock.
    const { scrumMaster, sessionId } = await setupSession();

    await createStory(scrumMaster, sessionId, {
      title: 'Implement login',
      description: null,
      priority: 'HIGH',
      labels: [],
    });

    const snapshot = await startSession(scrumMaster, sessionId);

    expect(snapshot.currentStory).not.toBeNull();
    expect(snapshot.currentRound).not.toBeNull();
    expect(snapshot.currentRound?.roundNumber).toBe(1);
    expect(snapshot.phase).toBe(ESTIMATION_PHASES.VOTING);
  });

  it('does not reopen a story that is already finished when navigating to it', async () => {
    const { scrumMaster, developer, backend, sessionId } = await setupSession();

    await createStory(scrumMaster, sessionId, {
      title: 'Already done',
      description: null,
      priority: 'LOW',
      labels: [],
    });
    await startSession(scrumMaster, sessionId);

    await submitVote(scrumMaster, sessionId, '5');
    await submitVote(developer, sessionId, '5');
    await submitVote(backend, sessionId, '5');
    await revealVotes(scrumMaster, sessionId);
    const finalized = await finalizeEstimate(scrumMaster, sessionId, '5');

    const storyId = finalized.currentStory?.id as string;
    const snapshot = await setCurrentStory(scrumMaster, sessionId, storyId);

    // Still finalised - navigating back to review it must not restart voting.
    expect(snapshot.phase).toBe(ESTIMATION_PHASES.FINALIZED);
    expect(snapshot.currentStory?.finalEstimate).toBe('5');
  });
});

describe('re-voting', () => {
  it('keeps every round in history and lets the team converge', async () => {
    const { scrumMaster, developer, backend, sessionId } = await setupSession();

    await createStory(scrumMaster, sessionId, {
      title: 'Implement payment validation',
      description: null,
      priority: 'HIGH',
      labels: [],
    });
    await startSession(scrumMaster, sessionId);

    // Round 1: wide spread, no agreement.
    await submitVote(scrumMaster, sessionId, '3');
    await submitVote(developer, sessionId, '5');
    await submitVote(backend, sessionId, '13');
    let snapshot = await revealVotes(scrumMaster, sessionId);
    expect(snapshot.currentRound?.statistics?.consensus).toBe(false);

    // Round 2 after discussion.
    snapshot = await startRevote(scrumMaster, sessionId);
    expect(snapshot.currentRound?.roundNumber).toBe(2);
    expect(snapshot.currentRound?.voteCount).toBe(0);
    // The previous round is preserved, not overwritten.
    expect(snapshot.roundHistory).toHaveLength(1);
    expect(snapshot.roundHistory[0]?.roundNumber).toBe(1);
    expect(snapshot.roundHistory[0]?.votes.map((vote) => vote.value).sort()).toEqual([
      '13',
      '3',
      '5',
    ]);

    await submitVote(scrumMaster, sessionId, '5');
    await submitVote(developer, sessionId, '5');
    await submitVote(backend, sessionId, '5');
    snapshot = await revealVotes(scrumMaster, sessionId);
    expect(snapshot.currentRound?.statistics?.consensus).toBe(true);

    snapshot = await finalizeEstimate(scrumMaster, sessionId, '5');
    expect(snapshot.currentStory?.finalEstimate).toBe('5');
    expect(snapshot.currentStory?.roundCount).toBe(2);
  });

  it('hides the new round from everyone, including votes cast in the old one', async () => {
    const { scrumMaster, developer, sessionId } = await setupSession();
    await createStory(scrumMaster, sessionId, {
      title: 'Improve search',
      description: null,
      priority: 'MEDIUM',
      labels: [],
    });
    await startSession(scrumMaster, sessionId);

    await submitVote(developer, sessionId, '8');
    await submitVote(scrumMaster, sessionId, '2');
    await revealVotes(scrumMaster, sessionId);
    const snapshot = await startRevote(scrumMaster, sessionId);

    expect(snapshot.currentRound?.votes).toBeNull();
    expect(snapshot.currentRound?.myVote).toBeNull();
    expect(snapshot.phase).toBe(ESTIMATION_PHASES.VOTING);
  });
});

describe('resetting votes', () => {
  it('clears the round without starting a new one', async () => {
    const { scrumMaster, developer, sessionId } = await setupSession();
    await createStory(scrumMaster, sessionId, {
      title: 'Add password reset',
      description: null,
      priority: 'MEDIUM',
      labels: [],
    });
    await startSession(scrumMaster, sessionId);

    await submitVote(developer, sessionId, '5');
    const snapshot = await resetVotes(scrumMaster, sessionId);

    expect(snapshot.currentRound?.roundNumber).toBe(1);
    expect(snapshot.currentRound?.voteCount).toBe(0);
    expect(snapshot.currentRound?.myVote).toBeNull();
  });
});

describe('auto reveal', () => {
  it('flips the cards by itself once the last person votes', async () => {
    const { scrumMaster, developer, backend, sessionId } = await setupSession({
      autoReveal: true,
    });

    await createStory(scrumMaster, sessionId, {
      title: 'Implement login',
      description: null,
      priority: 'HIGH',
      labels: [],
    });
    await startSession(scrumMaster, sessionId);

    await submitVote(scrumMaster, sessionId, '2');
    await submitVote(developer, sessionId, '2');
    const outcome = await submitVote(backend, sessionId, '2');

    expect(outcome.autoRevealed).toBe(true);

    const snapshot = await import('@/lib/session/snapshot').then((m) =>
      m.getSessionSnapshot(sessionId, developer),
    );
    expect(snapshot.phase).toBe(ESTIMATION_PHASES.REVEALED);
    expect(snapshot.currentRound?.votes).toHaveLength(3);
  });
});

describe('presence and the reveal', () => {
  it('does not let someone who has gone offline block the round', async () => {
    const { scrumMaster, developer, backend, sessionId } = await setupSession({
      autoReveal: true,
    });

    await createStory(scrumMaster, sessionId, {
      title: 'Improve search',
      description: null,
      priority: 'MEDIUM',
      labels: [],
    });
    await startSession(scrumMaster, sessionId);

    // Michael closed his laptop.
    await goOffline(sessionId, backend.id);

    await submitVote(scrumMaster, sessionId, '3');
    const outcome = await submitVote(developer, sessionId, '3');

    // Two of the three joined participants is now "everyone".
    expect(outcome.autoRevealed).toBe(true);
  });
});

describe('skipping', () => {
  it('marks the story skipped and counts it in the summary', async () => {
    const { scrumMaster, sessionId } = await setupSession();

    await createStory(scrumMaster, sessionId, {
      title: 'Spike: evaluate search engines',
      description: null,
      priority: 'LOW',
      labels: [],
    });
    await startSession(scrumMaster, sessionId);

    const snapshot = await skipStory(scrumMaster, sessionId);
    expect(snapshot.currentStory?.status).toBe(StoryStatus.SKIPPED);
    expect(snapshot.phase).toBe(ESTIMATION_PHASES.SKIPPED);

    await completeSession(scrumMaster, sessionId);
    const result = await prisma.sessionResult.findUniqueOrThrow({ where: { sessionId } });
    expect(result.skippedStories).toBe(1);
    expect(result.estimatedStories).toBe(0);
  });
});

describe('anonymous voting', () => {
  it('reveals the values without attributing them', async () => {
    const { scrumMaster, developer, backend, sessionId } = await setupSession({
      anonymous: true,
    });

    await createStory(scrumMaster, sessionId, {
      title: 'Redesign the settings page',
      description: null,
      priority: 'MEDIUM',
      labels: [],
    });
    await startSession(scrumMaster, sessionId);

    await submitVote(scrumMaster, sessionId, '13');
    await submitVote(developer, sessionId, '1');
    await submitVote(backend, sessionId, '5');
    const snapshot = await revealVotes(scrumMaster, sessionId);

    expect(snapshot.currentRound?.votes).toHaveLength(3);
    for (const vote of snapshot.currentRound?.votes ?? []) {
      expect(vote.user).toBeNull();
    }
    // Sorted by card value, so the order cannot be matched to the tick order.
    expect(snapshot.currentRound?.votes?.map((vote) => vote.value)).toEqual([
      '1',
      '5',
      '13',
    ]);
    expect(JSON.stringify(snapshot.currentRound?.votes)).not.toContain('Sarah');
  });
});

describe('observers', () => {
  it('can watch but cannot vote, and do not hold up the reveal', async () => {
    const { scrumMaster, developer, backend, sessionId } = await setupSession({
      autoReveal: true,
    });
    const stakeholder = await makeUser({ name: 'Priya Patel' });

    await joinSession(stakeholder, { id: sessionId }, { role: ParticipantRole.OBSERVER });
    await touchPresence(sessionId, [stakeholder.id]);

    await createStory(scrumMaster, sessionId, {
      title: 'Add audit log export',
      description: null,
      priority: 'MEDIUM',
      labels: [],
    });
    await startSession(scrumMaster, sessionId);

    await expect(submitVote(stakeholder, sessionId, '5')).rejects.toThrow(
      /observers can watch/i,
    );

    await submitVote(scrumMaster, sessionId, '8');
    await submitVote(developer, sessionId, '8');
    const outcome = await submitVote(backend, sessionId, '8');

    // The observer is not counted, so three voters is everyone.
    expect(outcome.autoRevealed).toBe(true);
  });
});
