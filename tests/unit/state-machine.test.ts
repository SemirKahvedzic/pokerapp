import { describe, expect, it } from 'vitest';

import { RoundState, SessionStatus, StoryStatus } from '@/generated/prisma/enums';
import {
  canTransition,
  canTransitionSession,
  derivePhase,
  ESTIMATION_ACTIONS,
  ESTIMATION_PHASES,
  isSessionLive,
  phaseToStoryStatus,
  type EstimationAction,
  type EstimationPhase,
} from '@/lib/session/state-machine';

describe('derivePhase', () => {
  it('is WAITING before voting opens', () => {
    expect(
      derivePhase({
        storyStatus: StoryStatus.PENDING,
        roundState: null,
        castVoteCount: 0,
        eligibleVoterCount: 4,
      }),
    ).toBe(ESTIMATION_PHASES.WAITING);
  });

  it('is VOTING while people are still deciding', () => {
    expect(
      derivePhase({
        storyStatus: StoryStatus.VOTING,
        roundState: RoundState.VOTING,
        castVoteCount: 3,
        eligibleVoterCount: 4,
      }),
    ).toBe(ESTIMATION_PHASES.VOTING);
  });

  it('becomes READY_TO_REVEAL once everyone has voted', () => {
    expect(
      derivePhase({
        storyStatus: StoryStatus.VOTING,
        roundState: RoundState.VOTING,
        castVoteCount: 4,
        eligibleVoterCount: 4,
      }),
    ).toBe(ESTIMATION_PHASES.READY_TO_REVEAL);
  });

  it('stays VOTING when there are no eligible voters at all', () => {
    // An empty room must not report itself as ready to reveal.
    expect(
      derivePhase({
        storyStatus: StoryStatus.VOTING,
        roundState: RoundState.VOTING,
        castVoteCount: 0,
        eligibleVoterCount: 0,
      }),
    ).toBe(ESTIMATION_PHASES.VOTING);
  });

  it('handles more votes than eligible voters, which happens when someone drops off mid-round', () => {
    expect(
      derivePhase({
        storyStatus: StoryStatus.VOTING,
        roundState: RoundState.VOTING,
        castVoteCount: 4,
        eligibleVoterCount: 3,
      }),
    ).toBe(ESTIMATION_PHASES.READY_TO_REVEAL);
  });

  it('is REVEALED after the reveal', () => {
    expect(
      derivePhase({
        storyStatus: StoryStatus.REVEALED,
        roundState: RoundState.REVEALED,
        castVoteCount: 4,
        eligibleVoterCount: 4,
      }),
    ).toBe(ESTIMATION_PHASES.REVEALED);
  });

  it('prefers the terminal story states over the round state', () => {
    expect(
      derivePhase({
        storyStatus: StoryStatus.ESTIMATED,
        roundState: RoundState.REVEALED,
        castVoteCount: 4,
        eligibleVoterCount: 4,
      }),
    ).toBe(ESTIMATION_PHASES.FINALIZED);

    expect(
      derivePhase({
        storyStatus: StoryStatus.SKIPPED,
        roundState: RoundState.VOTING,
        castVoteCount: 1,
        eligibleVoterCount: 4,
      }),
    ).toBe(ESTIMATION_PHASES.SKIPPED);
  });
});

describe('canTransition', () => {
  it('walks the documented happy path', () => {
    const path: Array<[EstimationPhase, EstimationAction, EstimationPhase]> = [
      [
        ESTIMATION_PHASES.WAITING,
        ESTIMATION_ACTIONS.START_VOTING,
        ESTIMATION_PHASES.VOTING,
      ],
      [ESTIMATION_PHASES.VOTING, ESTIMATION_ACTIONS.REVEAL, ESTIMATION_PHASES.REVEALED],
      [
        ESTIMATION_PHASES.REVEALED,
        ESTIMATION_ACTIONS.FINALIZE,
        ESTIMATION_PHASES.FINALIZED,
      ],
    ];

    for (const [from, action, expected] of path) {
      const result = canTransition(from, action);
      expect(result.allowed, `${from} --${action}-->`).toBe(true);
      if (result.allowed) expect(result.next).toBe(expected);
    }
  });

  it('allows a re-vote to reopen voting from a revealed round', () => {
    const result = canTransition(ESTIMATION_PHASES.REVEALED, ESTIMATION_ACTIONS.REVOTE);
    expect(result.allowed).toBe(true);
    if (result.allowed) expect(result.next).toBe(ESTIMATION_PHASES.VOTING);
  });

  it('lets a voter change their mind right up until the reveal', () => {
    expect(
      canTransition(ESTIMATION_PHASES.READY_TO_REVEAL, ESTIMATION_ACTIONS.SUBMIT_VOTE)
        .allowed,
    ).toBe(true);
  });

  it('refuses to reveal a story nobody has started voting on', () => {
    const result = canTransition(ESTIMATION_PHASES.WAITING, ESTIMATION_ACTIONS.REVEAL);
    expect(result.allowed).toBe(false);
    if (!result.allowed) expect(result.reason).toMatch(/nothing to reveal/i);
  });

  it('refuses votes once the cards are on the table', () => {
    const result = canTransition(
      ESTIMATION_PHASES.REVEALED,
      ESTIMATION_ACTIONS.SUBMIT_VOTE,
    );
    expect(result.allowed).toBe(false);
    if (!result.allowed) expect(result.reason).toMatch(/voting is not open/i);
  });

  it('refuses to finalize before the reveal', () => {
    // Finalising while votes are hidden would let a moderator set an estimate
    // that nobody has seen the votes for.
    expect(
      canTransition(ESTIMATION_PHASES.VOTING, ESTIMATION_ACTIONS.FINALIZE).allowed,
    ).toBe(false);
    expect(
      canTransition(ESTIMATION_PHASES.READY_TO_REVEAL, ESTIMATION_ACTIONS.FINALIZE)
        .allowed,
    ).toBe(false);
  });

  it('refuses a re-vote before a reveal', () => {
    expect(
      canTransition(ESTIMATION_PHASES.VOTING, ESTIMATION_ACTIONS.REVOTE).allowed,
    ).toBe(false);
  });

  it('does not silently re-finalize an already finalized story', () => {
    expect(
      canTransition(ESTIMATION_PHASES.FINALIZED, ESTIMATION_ACTIONS.FINALIZE).allowed,
    ).toBe(false);
  });

  it('reopens a finalized story into a fresh voting round', () => {
    const result = canTransition(ESTIMATION_PHASES.FINALIZED, ESTIMATION_ACTIONS.REOPEN);
    expect(result.allowed).toBe(true);
    if (result.allowed) expect(result.next).toBe(ESTIMATION_PHASES.VOTING);
  });

  it('can skip from any phase that is still in progress', () => {
    for (const phase of [
      ESTIMATION_PHASES.WAITING,
      ESTIMATION_PHASES.VOTING,
      ESTIMATION_PHASES.READY_TO_REVEAL,
      ESTIMATION_PHASES.REVEALED,
    ]) {
      expect(canTransition(phase, ESTIMATION_ACTIONS.SKIP).allowed).toBe(true);
    }
  });

  it('cannot skip a story that is already done', () => {
    expect(
      canTransition(ESTIMATION_PHASES.FINALIZED, ESTIMATION_ACTIONS.SKIP).allowed,
    ).toBe(false);
    expect(
      canTransition(ESTIMATION_PHASES.SKIPPED, ESTIMATION_ACTIONS.SKIP).allowed,
    ).toBe(false);
  });

  it('always explains a rejection in language that can be shown to a user', () => {
    const result = canTransition(ESTIMATION_PHASES.SKIPPED, ESTIMATION_ACTIONS.REVEAL);
    expect(result.allowed).toBe(false);
    if (!result.allowed) {
      expect(result.reason.length).toBeGreaterThan(0);
      expect(result.reason).not.toMatch(/undefined|null|Error/);
    }
  });
});

describe('phaseToStoryStatus', () => {
  it('maps every phase onto a persisted status', () => {
    expect(phaseToStoryStatus(ESTIMATION_PHASES.WAITING)).toBe(StoryStatus.PENDING);
    expect(phaseToStoryStatus(ESTIMATION_PHASES.VOTING)).toBe(StoryStatus.VOTING);
    expect(phaseToStoryStatus(ESTIMATION_PHASES.READY_TO_REVEAL)).toBe(
      StoryStatus.VOTING,
    );
    expect(phaseToStoryStatus(ESTIMATION_PHASES.REVEALED)).toBe(StoryStatus.REVEALED);
    expect(phaseToStoryStatus(ESTIMATION_PHASES.FINALIZED)).toBe(StoryStatus.ESTIMATED);
    expect(phaseToStoryStatus(ESTIMATION_PHASES.SKIPPED)).toBe(StoryStatus.SKIPPED);
  });
});

describe('session lifecycle', () => {
  it('follows draft -> active -> completed', () => {
    expect(canTransitionSession(SessionStatus.DRAFT, SessionStatus.ACTIVE)).toBe(true);
    expect(canTransitionSession(SessionStatus.ACTIVE, SessionStatus.COMPLETED)).toBe(
      true,
    );
  });

  it('can pause and resume', () => {
    expect(canTransitionSession(SessionStatus.ACTIVE, SessionStatus.PAUSED)).toBe(true);
    expect(canTransitionSession(SessionStatus.PAUSED, SessionStatus.ACTIVE)).toBe(true);
  });

  it('treats completed and cancelled as terminal', () => {
    for (const target of Object.values(SessionStatus)) {
      expect(canTransitionSession(SessionStatus.COMPLETED, target)).toBe(false);
      expect(canTransitionSession(SessionStatus.CANCELLED, target)).toBe(false);
    }
  });

  it('cannot skip straight from draft to completed', () => {
    expect(canTransitionSession(SessionStatus.DRAFT, SessionStatus.COMPLETED)).toBe(
      false,
    );
  });

  it('reports which statuses still accept moderation', () => {
    expect(isSessionLive(SessionStatus.ACTIVE)).toBe(true);
    expect(isSessionLive(SessionStatus.PAUSED)).toBe(true);
    expect(isSessionLive(SessionStatus.DRAFT)).toBe(false);
    expect(isSessionLive(SessionStatus.COMPLETED)).toBe(false);
    expect(isSessionLive(SessionStatus.CANCELLED)).toBe(false);
  });
});
