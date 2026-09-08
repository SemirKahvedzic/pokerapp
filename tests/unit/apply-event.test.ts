import { describe, expect, it } from 'vitest';

import {
  ParticipantRole,
  RoundState,
  SessionEventType,
  SessionStatus,
  StoryStatus,
} from '@/generated/prisma/enums';
import type { AnySessionEvent } from '@/lib/realtime/events';
import { applyEvent, applyEvents } from '@/lib/session/apply-event';
import type { SessionSnapshotDto } from '@/lib/session/dto';
import { ESTIMATION_PHASES } from '@/lib/session/state-machine';

/**
 * The client reducer must be safe to run on replayed events, because that is
 * exactly what happens after every reconnect.
 */

function snapshot(overrides: Partial<SessionSnapshotDto> = {}): SessionSnapshotDto {
  return {
    session: {
      id: 'session-1',
      code: 'ABC-234',
      name: 'Sprint 42 Planning',
      description: null,
      status: SessionStatus.ACTIVE,
      isDemo: false,
      team: null,
      createdBy: { id: 'alex', name: 'Alex', image: null, isGuest: false },
      startedAt: '2026-01-01T10:00:00.000Z',
      completedAt: null,
      createdAt: '2026-01-01T09:00:00.000Z',
    },
    settings: {
      scaleType: 'FIBONACCI',
      scaleValues: ['1', '2', '3', '5', '8'],
      autoReveal: false,
      allowObservers: true,
      anonymousVoting: false,
      allowGuests: true,
      pushEstimates: false,
      view: 'STANDARD',
      hasPassword: false,
      timerMode: 'COUNT_UP',
      perStorySeconds: null,
    },
    timer: {
      mode: 'COUNT_UP',
      running: false,
      accumulatedMs: 0,
      startedAt: null,
      perStorySeconds: null,
    },
    participants: [
      {
        id: 'p-alex',
        user: { id: 'alex', name: 'Alex', image: null, isGuest: false },
        role: ParticipantRole.MODERATOR,
        joinedAt: '2026-01-01T10:00:00.000Z',
        lastSeenAt: '2026-01-01T10:00:00.000Z',
        presence: 'online',
        hasVoted: false,
      },
      {
        id: 'p-sarah',
        user: { id: 'sarah', name: 'Sarah', image: null, isGuest: false },
        role: ParticipantRole.VOTER,
        joinedAt: '2026-01-01T10:00:00.000Z',
        lastSeenAt: '2026-01-01T10:00:00.000Z',
        presence: 'online',
        hasVoted: false,
      },
    ],
    stories: [],
    currentStory: {
      id: 'story-1',
      position: 1000,
      title: 'Implement password reset',
      status: StoryStatus.VOTING,
      priority: 'HIGH',
      externalKey: null,
      finalEstimate: null,
      description: null,
      labels: [],
      externalUrl: null,
      assignee: null,
      finalizedBy: null,
      finalizedAt: null,
      votingStartedAt: null,
      estimationDurationMs: null,
      roundCount: 1,
    },
    currentRound: {
      id: 'round-1',
      roundNumber: 1,
      state: RoundState.VOTING,
      startedAt: '2026-01-01T10:00:00.000Z',
      revealedAt: null,
      revealedBy: null,
      votedUserIds: [],
      voteCount: 0,
      eligibleVoterCount: 2,
      myVote: null,
      votes: null,
      statistics: null,
      suggestedEstimate: null,
    },
    roundHistory: [],
    phase: ESTIMATION_PHASES.VOTING,
    viewer: {
      userId: 'alex',
      role: ParticipantRole.MODERATOR,
      isModerator: true,
      canVote: true,
      canManageStories: true,
      canModerate: true,
    },
    reactionsEnabled: true,
    seq: 10,
    ...overrides,
  };
}

function voteSubmitted(seq: number, userId: string, voteCount: number): AnySessionEvent {
  return {
    seq,
    type: SessionEventType.VOTE_SUBMITTED,
    actorId: userId,
    createdAt: '2026-01-01T10:01:00.000Z',
    payload: { roundId: 'round-1', userId, voteCount, eligibleVoterCount: 2 },
  };
}

describe('idempotency', () => {
  it('ignores an event already reflected in the snapshot', () => {
    const base = snapshot();
    // seq 10 is what the snapshot was built at.
    expect(applyEvent(base, voteSubmitted(10, 'sarah', 1)).kind).toBe('ignored');
    expect(applyEvent(base, voteSubmitted(3, 'sarah', 1)).kind).toBe('ignored');
  });

  it('produces the same result when the same event is applied twice', () => {
    const base = snapshot();
    const first = applyEvent(base, voteSubmitted(11, 'sarah', 1));
    expect(first.kind).toBe('patched');
    if (first.kind !== 'patched') return;

    // Replayed after a reconnect: seq is no longer ahead, so it is dropped.
    const second = applyEvent(first.snapshot, voteSubmitted(11, 'sarah', 1));
    expect(second.kind).toBe('ignored');
    expect(first.snapshot.currentRound?.voteCount).toBe(1);
  });

  it('does not double count a voter who appears twice in a replay', () => {
    const base = snapshot();
    const result = applyEvents(base, [
      voteSubmitted(11, 'sarah', 1),
      voteSubmitted(12, 'sarah', 1),
    ]);

    expect(result.snapshot.currentRound?.votedUserIds).toEqual(['sarah']);
    expect(result.snapshot.currentRound?.voteCount).toBe(1);
  });
});

describe('vote events', () => {
  it('marks the participant as voted without learning the value', () => {
    const result = applyEvent(snapshot(), voteSubmitted(11, 'sarah', 1));
    expect(result.kind).toBe('patched');
    if (result.kind !== 'patched') return;

    const sarah = result.snapshot.participants.find((p) => p.user.id === 'sarah');
    expect(sarah?.hasVoted).toBe(true);
    // The reducer has no way to know the value, and neither does the payload.
    expect(result.snapshot.currentRound?.votes).toBeNull();
    expect(JSON.stringify(result.snapshot.currentRound)).not.toContain('value');
  });

  it('advances the phase to READY_TO_REVEAL when the last vote lands', () => {
    const result = applyEvents(snapshot(), [
      voteSubmitted(11, 'sarah', 1),
      voteSubmitted(12, 'alex', 2),
    ]);
    expect(result.snapshot.phase).toBe(ESTIMATION_PHASES.READY_TO_REVEAL);
  });

  it('clears only the viewer own card on retraction', () => {
    const withVotes = applyEvents(snapshot(), [voteSubmitted(11, 'alex', 1)]).snapshot;
    const voted = {
      ...withVotes,
      currentRound: { ...withVotes.currentRound!, myVote: '5' },
    };

    const otherRetracts = applyEvent(voted, {
      seq: 12,
      type: SessionEventType.VOTE_RETRACTED,
      actorId: 'sarah',
      createdAt: '2026-01-01T10:02:00.000Z',
      payload: {
        roundId: 'round-1',
        userId: 'sarah',
        voteCount: 1,
        eligibleVoterCount: 2,
      },
    });
    expect(otherRetracts.kind).toBe('patched');
    if (otherRetracts.kind !== 'patched') return;
    expect(otherRetracts.snapshot.currentRound?.myVote).toBe('5');

    const selfRetracts = applyEvent(otherRetracts.snapshot, {
      seq: 13,
      type: SessionEventType.VOTE_RETRACTED,
      actorId: 'alex',
      createdAt: '2026-01-01T10:03:00.000Z',
      payload: {
        roundId: 'round-1',
        userId: 'alex',
        voteCount: 0,
        eligibleVoterCount: 2,
      },
    });
    expect(selfRetracts.kind).toBe('patched');
    if (selfRetracts.kind !== 'patched') return;
    expect(selfRetracts.snapshot.currentRound?.myVote).toBeNull();
  });

  it('asks for a resync when the event is about a round we are not showing', () => {
    const stale: AnySessionEvent = {
      seq: 11,
      type: SessionEventType.VOTE_SUBMITTED,
      actorId: 'sarah',
      createdAt: '2026-01-01T10:01:00.000Z',
      payload: {
        roundId: 'a-different-round',
        userId: 'sarah',
        voteCount: 1,
        eligibleVoterCount: 2,
      },
    };
    expect(applyEvent(snapshot(), stale).kind).toBe('resync');
  });
});

describe('structural events', () => {
  it('always asks the server rather than guessing', () => {
    // Reveal in particular must never be patched client-side: the values are
    // not in the payload, and inventing them would be a security hole.
    for (const type of [
      SessionEventType.VOTES_REVEALED,
      SessionEventType.ESTIMATE_FINALIZED,
      SessionEventType.STORY_CHANGED,
      SessionEventType.REVOTE_STARTED,
      SessionEventType.SESSION_COMPLETED,
    ]) {
      const result = applyEvent(snapshot(), {
        seq: 11,
        type,
        actorId: 'alex',
        createdAt: '2026-01-01T10:01:00.000Z',
        payload: {},
      } as AnySessionEvent);
      expect(result.kind, type).toBe('resync');
    }
  });

  it('stops folding a batch at the first event that needs the server', () => {
    const result = applyEvents(snapshot(), [
      voteSubmitted(11, 'sarah', 1),
      {
        seq: 12,
        type: SessionEventType.VOTES_REVEALED,
        actorId: 'alex',
        createdAt: '2026-01-01T10:02:00.000Z',
        payload: { roundId: 'round-1', storyId: 'story-1' },
      },
      voteSubmitted(13, 'alex', 2),
    ]);

    expect(result.needsResync).toBe(true);
    // The patch before the barrier is kept, so the UI is not thrown away.
    expect(result.snapshot.seq).toBe(11);
  });
});

describe('presence events', () => {
  it('updates the participant last seen time', () => {
    const result = applyEvent(snapshot(), {
      seq: 11,
      type: SessionEventType.PRESENCE_UPDATED,
      actorId: 'sarah',
      createdAt: '2026-01-01T10:01:00.000Z',
      payload: { userId: 'sarah', lastSeenAt: new Date().toISOString() },
    });

    expect(result.kind).toBe('patched');
    if (result.kind !== 'patched') return;
    const sarah = result.snapshot.participants.find((p) => p.user.id === 'sarah');
    expect(sarah?.presence).toBe('online');
  });
});
