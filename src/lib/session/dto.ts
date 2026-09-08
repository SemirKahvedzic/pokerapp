import type {
  EstimationScaleType,
  ParticipantRole,
  RoundState,
  SessionStatus,
  SessionView,
  StoryPriority,
  StoryStatus,
  TimerMode,
} from '@/generated/prisma/enums';

import type { RoundStatistics } from '../estimation/stats';
import type { EstimationPhase } from './state-machine';

/**
 * Wire types shared by the API, the SSE payloads and the client cache.
 *
 * These are the *only* shapes that reach the browser. Nothing here carries a
 * password hash, an email for a user you cannot see, or - before the reveal -
 * anyone else's vote.
 */

export interface UserSummaryDto {
  readonly id: string;
  readonly name: string;
  readonly image: string | null;
  readonly isGuest: boolean;
}

export type PresenceStatus = 'online' | 'reconnecting' | 'offline';

export interface ParticipantDto {
  readonly id: string;
  readonly user: UserSummaryDto;
  readonly role: ParticipantRole;
  readonly joinedAt: string;
  readonly lastSeenAt: string;
  readonly presence: PresenceStatus;
  /** Whether this participant has voted in the current round. Never the value. */
  readonly hasVoted: boolean;
}

export interface StorySummaryDto {
  readonly id: string;
  readonly position: number;
  readonly title: string;
  readonly status: StoryStatus;
  readonly priority: StoryPriority;
  readonly externalKey: string | null;
  readonly finalEstimate: string | null;
}

export interface StoryDto extends StorySummaryDto {
  readonly description: string | null;
  readonly labels: readonly string[];
  readonly externalUrl: string | null;
  readonly assignee: UserSummaryDto | null;
  readonly finalizedBy: UserSummaryDto | null;
  readonly finalizedAt: string | null;
  readonly votingStartedAt: string | null;
  readonly estimationDurationMs: number | null;
  readonly roundCount: number;
}

/** A single revealed vote. Only ever produced after a reveal. */
export interface RevealedVoteDto {
  /** Null when the session is configured for anonymous voting. */
  readonly user: UserSummaryDto | null;
  readonly value: string;
  readonly numericValue: number | null;
}

export interface RoundDto {
  readonly id: string;
  readonly roundNumber: number;
  readonly state: RoundState;
  readonly startedAt: string;
  readonly revealedAt: string | null;
  readonly revealedBy: UserSummaryDto | null;
  /** Ids of participants who have submitted. Values are not included. */
  readonly votedUserIds: readonly string[];
  readonly voteCount: number;
  readonly eligibleVoterCount: number;
  /** The viewer's own card, so their selection survives a reload. */
  readonly myVote: string | null;
  /** Populated only once the round is revealed; null beforehand. */
  readonly votes: readonly RevealedVoteDto[] | null;
  readonly statistics: RoundStatistics | null;
  /** Card the moderator is most likely to pick. Revealed rounds only. */
  readonly suggestedEstimate: string | null;
}

/** A completed round, shown in the per-story estimation history. */
export interface RoundHistoryDto {
  readonly id: string;
  readonly roundNumber: number;
  readonly revealedAt: string | null;
  readonly votes: readonly RevealedVoteDto[];
  readonly statistics: RoundStatistics | null;
}

export interface SessionSettingsDto {
  readonly scaleType: EstimationScaleType;
  readonly scaleValues: readonly string[];
  readonly autoReveal: boolean;
  readonly allowObservers: boolean;
  readonly anonymousVoting: boolean;
  readonly allowGuests: boolean;
  /** Write agreed estimates back to the tracker when the session finishes. */
  readonly pushEstimates: boolean;
  /** Which layout the room renders. Cosmetic; voting is identical. */
  readonly view: SessionView;
  readonly hasPassword: boolean;
  readonly timerMode: TimerMode;
  readonly perStorySeconds: number | null;
}

export interface TimerStateDto {
  readonly mode: TimerMode;
  readonly running: boolean;
  /** Milliseconds banked before the current run started. */
  readonly accumulatedMs: number;
  /** ISO timestamp the current run started at, or null when paused. */
  readonly startedAt: string | null;
  readonly perStorySeconds: number | null;
}

export interface SessionHeaderDto {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly description: string | null;
  readonly status: SessionStatus;
  readonly isDemo: boolean;
  readonly team: { readonly id: string; readonly name: string } | null;
  readonly createdBy: UserSummaryDto;
  readonly startedAt: string | null;
  readonly completedAt: string | null;
  readonly createdAt: string;
}

/**
 * Everything the session room needs to render, plus the event cursor that the
 * SSE stream resumes from. Fetched once on mount and after any reconnect that
 * could not be closed by replay.
 */
export interface SessionSnapshotDto {
  readonly session: SessionHeaderDto;
  readonly settings: SessionSettingsDto;
  readonly timer: TimerStateDto;
  readonly participants: readonly ParticipantDto[];
  readonly stories: readonly StorySummaryDto[];
  readonly currentStory: StoryDto | null;
  readonly currentRound: RoundDto | null;
  readonly roundHistory: readonly RoundHistoryDto[];
  readonly phase: EstimationPhase;
  /** Permissions for the viewer, so the UI renders only what they may do. */
  readonly viewer: ViewerDto;
  /**
   * Whether this deployment can deliver reactions - a property of the host,
   * not of the session. It travels with the snapshot because the room is what
   * needs to know, and a tray that cannot send anything is worse than none.
   */
  readonly reactionsEnabled: boolean;
  /** Latest event sequence reflected in this snapshot. */
  readonly seq: number;
}

export interface ViewerDto {
  readonly userId: string;
  readonly role: ParticipantRole | null;
  readonly isModerator: boolean;
  readonly canVote: boolean;
  readonly canManageStories: boolean;
  readonly canModerate: boolean;
}

export interface SessionSummaryDto {
  readonly session: SessionHeaderDto;
  readonly totalStories: number;
  readonly estimatedStories: number;
  readonly skippedStories: number;
  readonly pendingStories: number;
  readonly durationMs: number;
  readonly averageEstimate: number | null;
  readonly consensusRate: number;
  readonly totalRounds: number;
  readonly participantCount: number;
  readonly stories: readonly SessionSummaryStoryDto[];
  /**
   * Whether this viewer may write the estimates back to the tracker. Decided
   * here rather than in the page so the button and the endpoint cannot
   * disagree about who the moderator is.
   */
  readonly canPushEstimates: boolean;
}

export interface SessionSummaryStoryDto {
  readonly id: string;
  readonly title: string;
  readonly externalKey: string | null;
  readonly status: StoryStatus;
  readonly finalEstimate: string | null;
  /** True when the session was closed with no estimate set and the
   *  votes supplied one. Nobody chose it, so the summary says so. */
  readonly autoEstimated: boolean;
  readonly rounds: number;
  readonly votes: readonly string[];
  readonly consensus: boolean;
  readonly durationMs: number | null;
  /**
   * True when this exact estimate is in the tracker. False covers both "never
   * pushed" and "pushed, then re-voted" - the second is why a timestamp alone
   * would not do.
   */
  readonly inTracker: boolean;
}
