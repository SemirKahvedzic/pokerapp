import { describe, expect, it } from 'vitest';

import { ParticipantRole, RoundState } from '@/generated/prisma/enums';
import {
  countEligibleVoters,
  serializeParticipant,
  serializeRound,
  type ParticipantRow,
  type RoundRow,
  type UserRow,
} from '@/lib/session/serialize';

/**
 * Hidden voting is the core promise of the product, so it is tested against
 * the serialised output rather than against the UI: whatever the room renders,
 * the value simply is not in the bytes the server sends before a reveal.
 */

const FIBONACCI = ['1', '2', '3', '5', '8', '13', '?'];

function user(id: string, name: string): UserRow {
  return { id, name, image: null, isGuest: false };
}

const alex = user('alex', 'Alex Johnson');
const sarah = user('sarah', 'Sarah Miller');
const john = user('john', 'John Smith');

function round(state: RoundState, entries: Array<[UserRow, string]>): RoundRow {
  return {
    id: 'round-1',
    roundNumber: 1,
    state,
    startedAt: new Date('2026-01-01T10:00:00Z'),
    revealedAt: state === RoundState.REVEALED ? new Date('2026-01-01T10:05:00Z') : null,
    revealedBy: state === RoundState.REVEALED ? alex : null,
    votes: entries.map(([voter, value]) => ({
      userId: voter.id,
      value,
      numericValue: Number.isFinite(Number(value)) ? Number(value) : null,
      user: voter,
    })),
  };
}

const hiddenRound = round(RoundState.VOTING, [
  [alex, '5'],
  [sarah, '8'],
  [john, '3'],
]);

describe('serializeRound while voting is open', () => {
  const dto = serializeRound(hiddenRound, {
    viewerId: sarah.id,
    anonymousVoting: false,
    eligibleVoterCount: 4,
    scaleValues: FIBONACCI,
  });

  it('exposes no votes array at all', () => {
    expect(dto.votes).toBeNull();
  });

  it('exposes no statistics that could be inverted to recover values', () => {
    // An average plus a count is enough to derive a missing vote, so the
    // statistics must be withheld too, not just the raw values.
    expect(dto.statistics).toBeNull();
    expect(dto.suggestedEstimate).toBeNull();
  });

  it('leaks no other participant value anywhere in the payload', () => {
    const serialized = JSON.stringify(dto);
    // Sarah may see her own 8. Nobody else's card may appear.
    expect(serialized).not.toContain('"5"');
    expect(serialized).not.toContain('"3"');
  });

  it('still reports who has voted, so the room can show progress', () => {
    expect(dto.votedUserIds).toEqual(['alex', 'sarah', 'john']);
    expect(dto.voteCount).toBe(3);
    expect(dto.eligibleVoterCount).toBe(4);
  });

  it('returns the viewer their own card so a reload keeps their selection', () => {
    expect(dto.myVote).toBe('8');
  });

  it('gives a non-voter no card', () => {
    const observerView = serializeRound(hiddenRound, {
      viewerId: 'someone-else',
      anonymousVoting: false,
      eligibleVoterCount: 4,
      scaleValues: FIBONACCI,
    });
    expect(observerView.myVote).toBeNull();
    expect(observerView.votes).toBeNull();
  });
});

describe('serializeRound after the reveal', () => {
  const revealed = round(RoundState.REVEALED, [
    [alex, '5'],
    [sarah, '8'],
    [john, '5'],
  ]);

  const dto = serializeRound(revealed, {
    viewerId: john.id,
    anonymousVoting: false,
    eligibleVoterCount: 3,
    scaleValues: FIBONACCI,
  });

  it('attributes each value to its voter', () => {
    expect(dto.votes).toEqual([
      {
        user: { id: 'alex', name: 'Alex Johnson', image: null, isGuest: false },
        value: '5',
        numericValue: 5,
      },
      {
        user: { id: 'sarah', name: 'Sarah Miller', image: null, isGuest: false },
        value: '8',
        numericValue: 8,
      },
      {
        user: { id: 'john', name: 'John Smith', image: null, isGuest: false },
        value: '5',
        numericValue: 5,
      },
    ]);
  });

  it('publishes the statistics', () => {
    expect(dto.statistics?.average).toBe(6);
    expect(dto.statistics?.median).toBe(5);
    expect(dto.statistics?.consensus).toBe(false);
    expect(dto.suggestedEstimate).toBe('5');
  });

  it('records who revealed', () => {
    expect(dto.revealedBy?.id).toBe('alex');
  });
});

describe('a round that was closed without ever being revealed', () => {
  // Happens when a story is skipped mid-vote. Those cards were never shown to
  // the team, so they must stay hidden permanently - closing is not revealing.
  const abandoned: RoundRow = {
    id: 'round-abandoned',
    roundNumber: 1,
    state: RoundState.CLOSED,
    startedAt: new Date('2026-01-01T10:00:00Z'),
    revealedAt: null,
    revealedBy: null,
    votes: [
      { userId: alex.id, value: '21', numericValue: 21, user: alex },
      { userId: sarah.id, value: '2', numericValue: 2, user: sarah },
    ],
  };

  it('keeps the values hidden forever', () => {
    const dto = serializeRound(abandoned, {
      viewerId: john.id,
      anonymousVoting: false,
      eligibleVoterCount: 3,
      scaleValues: FIBONACCI,
    });

    expect(dto.votes).toBeNull();
    expect(dto.statistics).toBeNull();
    expect(JSON.stringify(dto)).not.toContain('"21"');
  });
});

describe('a revealed round that was then closed by finalizing', () => {
  // Setting the final estimate closes the round. The cards that produced that
  // estimate must remain visible, otherwise the reveal panel blanks out the
  // moment the moderator agrees on a number.
  const finalized: RoundRow = {
    id: 'round-finalized',
    roundNumber: 1,
    state: RoundState.CLOSED,
    startedAt: new Date('2026-01-01T10:00:00Z'),
    revealedAt: new Date('2026-01-01T10:05:00Z'),
    revealedBy: alex,
    votes: [
      { userId: alex.id, value: '5', numericValue: 5, user: alex },
      { userId: sarah.id, value: '5', numericValue: 5, user: sarah },
    ],
  };

  it('still shows the votes and statistics', () => {
    const dto = serializeRound(finalized, {
      viewerId: john.id,
      anonymousVoting: false,
      eligibleVoterCount: 2,
      scaleValues: FIBONACCI,
    });

    expect(dto.votes).toHaveLength(2);
    expect(dto.statistics?.consensus).toBe(true);
    expect(dto.statistics?.average).toBe(5);
  });
});

describe('anonymous voting', () => {
  const revealed = round(RoundState.REVEALED, [
    [alex, '13'],
    [sarah, '1'],
    [john, '5'],
  ]);

  const dto = serializeRound(revealed, {
    viewerId: john.id,
    anonymousVoting: true,
    eligibleVoterCount: 3,
    scaleValues: FIBONACCI,
  });

  it('publishes the values without the voters', () => {
    expect(dto.votes).toHaveLength(3);
    for (const vote of dto.votes ?? []) {
      expect(vote.user).toBeNull();
    }
  });

  it('sorts by card value so the order cannot be matched back to the voted ticks', () => {
    // Insertion order was 13, 1, 5. Publishing that order alongside the
    // already-visible "who voted when" ticks would de-anonymise the round.
    expect((dto.votes ?? []).map((vote) => vote.value)).toEqual(['1', '5', '13']);
  });

  it('still computes the statistics', () => {
    expect(dto.statistics?.average).toBeCloseTo(6.33, 2);
  });

  it('mentions no participant name anywhere', () => {
    const serialized = JSON.stringify(dto.votes);
    expect(serialized).not.toContain('Alex');
    expect(serialized).not.toContain('Sarah');
    expect(serialized).not.toContain('John');
  });
});

describe('eligible voter counting', () => {
  const now = new Date('2026-01-01T12:00:00Z');

  function participant(
    id: string,
    role: ParticipantRole,
    secondsSinceSeen: number,
  ): ParticipantRow {
    return {
      id: `p-${id}`,
      role,
      joinedAt: new Date('2026-01-01T11:00:00Z'),
      lastSeenAt: new Date(now.getTime() - secondsSinceSeen * 1000),
      user: user(id, id),
    };
  }

  it('counts voters and moderators but not observers', () => {
    const participants = [
      participant('a', ParticipantRole.VOTER, 1),
      participant('b', ParticipantRole.MODERATOR, 1),
      participant('c', ParticipantRole.OBSERVER, 1),
    ];
    expect(countEligibleVoters(participants, now)).toBe(2);
  });

  it('drops participants who have gone offline', () => {
    // Otherwise one closed laptop blocks the reveal for the whole team.
    const participants = [
      participant('a', ParticipantRole.VOTER, 1),
      participant('b', ParticipantRole.VOTER, 5 * 60),
    ];
    expect(countEligibleVoters(participants, now)).toBe(1);
  });

  it('keeps briefly disconnected participants in the count', () => {
    const participants = [
      participant('a', ParticipantRole.VOTER, 1),
      participant('b', ParticipantRole.VOTER, 40),
    ];
    expect(countEligibleVoters(participants, now)).toBe(2);
  });
});

describe('serializeParticipant', () => {
  const now = new Date('2026-01-01T12:00:00Z');

  it('reports presence and voting state without the value', () => {
    const dto = serializeParticipant(
      {
        id: 'p-1',
        role: ParticipantRole.VOTER,
        joinedAt: new Date('2026-01-01T11:00:00Z'),
        lastSeenAt: new Date(now.getTime() - 2_000),
        user: alex,
      },
      new Set(['alex']),
      now,
    );

    expect(dto.presence).toBe('online');
    expect(dto.hasVoted).toBe(true);
    expect(JSON.stringify(dto)).not.toContain('value');
  });

  it('marks a stale heartbeat as reconnecting and then offline', () => {
    const base = {
      id: 'p-1',
      role: ParticipantRole.VOTER,
      joinedAt: new Date('2026-01-01T11:00:00Z'),
      user: alex,
    };

    const reconnecting = serializeParticipant(
      { ...base, lastSeenAt: new Date(now.getTime() - 40_000) },
      new Set(),
      now,
    );
    expect(reconnecting.presence).toBe('reconnecting');

    const offline = serializeParticipant(
      { ...base, lastSeenAt: new Date(now.getTime() - 5 * 60_000) },
      new Set(),
      now,
    );
    expect(offline.presence).toBe('offline');
  });
});
