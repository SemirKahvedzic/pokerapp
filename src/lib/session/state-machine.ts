import { RoundState, SessionStatus, StoryStatus } from '@/generated/prisma/enums';

/**
 * The estimation state machine.
 *
 * Pure and data-free: every service calls `assertTransition` before mutating,
 * so an invalid move is rejected with a 409 instead of corrupting a session.
 *
 *   WAITING ──start──▶ VOTING ──(everyone voted)──▶ READY_TO_REVEAL
 *                        │                              │
 *                        └───────── reveal ─────────────┴──▶ REVEALED
 *                                                              │
 *                          re-vote (opens a new round) ◀───────┤
 *                                                              ▼
 *                                                          FINALIZED
 *
 *   WAITING | VOTING | READY_TO_REVEAL | REVEALED ── skip ──▶ SKIPPED
 */

export const ESTIMATION_PHASES = {
  /** A story is selected but voting has not been opened. */
  WAITING: 'WAITING',
  VOTING: 'VOTING',
  /** Still hidden, but every eligible voter has submitted. */
  READY_TO_REVEAL: 'READY_TO_REVEAL',
  REVEALED: 'REVEALED',
  FINALIZED: 'FINALIZED',
  SKIPPED: 'SKIPPED',
} as const;

export type EstimationPhase = (typeof ESTIMATION_PHASES)[keyof typeof ESTIMATION_PHASES];

export const ESTIMATION_ACTIONS = {
  START_VOTING: 'START_VOTING',
  SUBMIT_VOTE: 'SUBMIT_VOTE',
  RETRACT_VOTE: 'RETRACT_VOTE',
  REVEAL: 'REVEAL',
  /** Clear the current round's votes without starting a new round. */
  RESET: 'RESET',
  /** Close the revealed round and open a fresh one, keeping the history. */
  REVOTE: 'REVOTE',
  FINALIZE: 'FINALIZE',
  SKIP: 'SKIP',
  /** Moderator reopens an already-finalised story to estimate it again. */
  REOPEN: 'REOPEN',
} as const;

export type EstimationAction =
  (typeof ESTIMATION_ACTIONS)[keyof typeof ESTIMATION_ACTIONS];

type TransitionTable = Readonly<
  Record<EstimationPhase, Partial<Record<EstimationAction, EstimationPhase>>>
>;

/**
 * Allowed moves. A missing entry is a rejected transition - the table is the
 * single source of truth, so there is no second place to keep in sync.
 */
const TRANSITIONS: TransitionTable = {
  [ESTIMATION_PHASES.WAITING]: {
    [ESTIMATION_ACTIONS.START_VOTING]: ESTIMATION_PHASES.VOTING,
    [ESTIMATION_ACTIONS.SKIP]: ESTIMATION_PHASES.SKIPPED,
  },
  [ESTIMATION_PHASES.VOTING]: {
    // Voting keeps the phase; the derived phase is recomputed from the tally.
    [ESTIMATION_ACTIONS.SUBMIT_VOTE]: ESTIMATION_PHASES.VOTING,
    [ESTIMATION_ACTIONS.RETRACT_VOTE]: ESTIMATION_PHASES.VOTING,
    [ESTIMATION_ACTIONS.REVEAL]: ESTIMATION_PHASES.REVEALED,
    [ESTIMATION_ACTIONS.RESET]: ESTIMATION_PHASES.VOTING,
    [ESTIMATION_ACTIONS.SKIP]: ESTIMATION_PHASES.SKIPPED,
  },
  [ESTIMATION_PHASES.READY_TO_REVEAL]: {
    // Changing your mind is allowed right up until the reveal.
    [ESTIMATION_ACTIONS.SUBMIT_VOTE]: ESTIMATION_PHASES.READY_TO_REVEAL,
    [ESTIMATION_ACTIONS.RETRACT_VOTE]: ESTIMATION_PHASES.VOTING,
    [ESTIMATION_ACTIONS.REVEAL]: ESTIMATION_PHASES.REVEALED,
    [ESTIMATION_ACTIONS.RESET]: ESTIMATION_PHASES.VOTING,
    [ESTIMATION_ACTIONS.SKIP]: ESTIMATION_PHASES.SKIPPED,
  },
  [ESTIMATION_PHASES.REVEALED]: {
    [ESTIMATION_ACTIONS.REVOTE]: ESTIMATION_PHASES.VOTING,
    [ESTIMATION_ACTIONS.FINALIZE]: ESTIMATION_PHASES.FINALIZED,
    [ESTIMATION_ACTIONS.SKIP]: ESTIMATION_PHASES.SKIPPED,
  },
  [ESTIMATION_PHASES.FINALIZED]: {
    // Correcting a mistaken estimate is a moderator-only reopen, never a
    // silent edit - the new round is recorded alongside the old ones.
    [ESTIMATION_ACTIONS.REOPEN]: ESTIMATION_PHASES.VOTING,
  },
  [ESTIMATION_PHASES.SKIPPED]: {
    [ESTIMATION_ACTIONS.REOPEN]: ESTIMATION_PHASES.WAITING,
  },
};

export type TransitionResult =
  | { readonly allowed: true; readonly next: EstimationPhase }
  | { readonly allowed: false; readonly reason: string };

/** Human-readable explanation for a rejected move, shown to the moderator. */
const REJECTION_REASONS: Partial<Record<EstimationAction, string>> = {
  [ESTIMATION_ACTIONS.REVEAL]: 'There is nothing to reveal right now.',
  [ESTIMATION_ACTIONS.SUBMIT_VOTE]: 'Voting is not open for this story.',
  [ESTIMATION_ACTIONS.RETRACT_VOTE]: 'Voting is not open for this story.',
  [ESTIMATION_ACTIONS.FINALIZE]: 'Reveal the votes before setting a final estimate.',
  [ESTIMATION_ACTIONS.REVOTE]: 'A re-vote can only start after the votes are revealed.',
  [ESTIMATION_ACTIONS.RESET]: 'There are no votes to reset.',
  [ESTIMATION_ACTIONS.START_VOTING]: 'Voting has already started for this story.',
  [ESTIMATION_ACTIONS.SKIP]: 'This story can no longer be skipped.',
  [ESTIMATION_ACTIONS.REOPEN]:
    'This story is not finished, so there is nothing to reopen.',
};

export function canTransition(
  phase: EstimationPhase,
  action: EstimationAction,
): TransitionResult {
  const next = TRANSITIONS[phase][action];
  if (next === undefined) {
    return {
      allowed: false,
      reason: REJECTION_REASONS[action] ?? 'That action is not available right now.',
    };
  }
  return { allowed: true, next };
}

export interface PhaseInput {
  readonly storyStatus: StoryStatus;
  readonly roundState: RoundState | null;
  readonly castVoteCount: number;
  readonly eligibleVoterCount: number;
}

/**
 * Derive the current phase from stored data.
 *
 * READY_TO_REVEAL is computed, never persisted: a participant leaving mid-vote
 * changes the answer, and a stored flag would go stale the moment they do.
 */
export function derivePhase(input: PhaseInput): EstimationPhase {
  const { storyStatus, roundState, castVoteCount, eligibleVoterCount } = input;

  if (storyStatus === StoryStatus.SKIPPED) return ESTIMATION_PHASES.SKIPPED;
  if (storyStatus === StoryStatus.ESTIMATED) return ESTIMATION_PHASES.FINALIZED;
  if (roundState === RoundState.REVEALED) return ESTIMATION_PHASES.REVEALED;

  if (roundState === RoundState.VOTING) {
    const everyoneVoted = eligibleVoterCount > 0 && castVoteCount >= eligibleVoterCount;
    return everyoneVoted ? ESTIMATION_PHASES.READY_TO_REVEAL : ESTIMATION_PHASES.VOTING;
  }

  return ESTIMATION_PHASES.WAITING;
}

/** Map a phase back onto the persisted story status. */
export function phaseToStoryStatus(phase: EstimationPhase): StoryStatus {
  switch (phase) {
    case ESTIMATION_PHASES.WAITING:
      return StoryStatus.PENDING;
    case ESTIMATION_PHASES.VOTING:
    case ESTIMATION_PHASES.READY_TO_REVEAL:
      return StoryStatus.VOTING;
    case ESTIMATION_PHASES.REVEALED:
      return StoryStatus.REVEALED;
    case ESTIMATION_PHASES.FINALIZED:
      return StoryStatus.ESTIMATED;
    case ESTIMATION_PHASES.SKIPPED:
      return StoryStatus.SKIPPED;
  }
}

// ---------------------------------------------------------------------------
// Session lifecycle
// ---------------------------------------------------------------------------

const SESSION_TRANSITIONS: Readonly<Record<SessionStatus, readonly SessionStatus[]>> = {
  [SessionStatus.DRAFT]: [SessionStatus.ACTIVE, SessionStatus.CANCELLED],
  [SessionStatus.ACTIVE]: [
    SessionStatus.PAUSED,
    SessionStatus.COMPLETED,
    SessionStatus.CANCELLED,
  ],
  [SessionStatus.PAUSED]: [
    SessionStatus.ACTIVE,
    SessionStatus.COMPLETED,
    SessionStatus.CANCELLED,
  ],
  // Terminal: a finished session is a historical record.
  [SessionStatus.COMPLETED]: [],
  [SessionStatus.CANCELLED]: [],
};

export function canTransitionSession(from: SessionStatus, to: SessionStatus): boolean {
  return SESSION_TRANSITIONS[from].includes(to);
}

/** True while the session still accepts votes and moderation. */
export function isSessionLive(status: SessionStatus): boolean {
  return status === SessionStatus.ACTIVE || status === SessionStatus.PAUSED;
}
