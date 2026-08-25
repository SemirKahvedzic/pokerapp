import { SessionEventType, type ParticipantRole } from '@/generated/prisma/enums';

/**
 * The real-time event model.
 *
 * TWO RULES GOVERN EVERY PAYLOAD BELOW.
 *
 * 1. Payloads are viewer-independent. One row in `session_events` is replayed
 *    to every participant, so it can never hold anything that depends on who
 *    is reading it, and it can never hold an unrevealed vote value.
 *
 * 2. Payloads describe *what happened*, not the resulting state. Only the
 *    high-frequency events (voting and presence) carry enough to patch the
 *    client cache directly. Everything structural asks the client to re-read
 *    the snapshot, which keeps per-viewer redaction in exactly one place
 *    (`serializeRound`) instead of duplicating it into event payloads.
 */

export interface SessionEventPayloads {
  [SessionEventType.USER_JOINED]: {
    userId: string;
    name: string;
    role: ParticipantRole;
  };
  [SessionEventType.USER_LEFT]: { userId: string };
  [SessionEventType.PRESENCE_UPDATED]: { userId: string; lastSeenAt: string };
  /** Note the absence of a `value` field. That absence is the feature. */
  [SessionEventType.VOTE_SUBMITTED]: {
    roundId: string;
    userId: string;
    voteCount: number;
    eligibleVoterCount: number;
  };
  [SessionEventType.VOTE_RETRACTED]: {
    roundId: string;
    userId: string;
    voteCount: number;
    eligibleVoterCount: number;
  };
  [SessionEventType.ALL_VOTED]: { roundId: string; voteCount: number };
  [SessionEventType.VOTES_REVEALED]: { roundId: string; storyId: string };
  [SessionEventType.VOTES_RESET]: { roundId: string; storyId: string };
  [SessionEventType.REVOTE_STARTED]: {
    storyId: string;
    roundId: string;
    roundNumber: number;
  };
  [SessionEventType.ESTIMATE_FINALIZED]: {
    storyId: string;
    finalEstimate: string;
  };
  [SessionEventType.STORY_CHANGED]: { storyId: string | null };
  [SessionEventType.STORY_CREATED]: { storyId: string; title: string };
  [SessionEventType.STORY_UPDATED]: { storyId: string };
  [SessionEventType.STORY_DELETED]: { storyId: string };
  [SessionEventType.STORIES_REORDERED]: { storyIds: string[] };
  [SessionEventType.STORY_SKIPPED]: { storyId: string };
  [SessionEventType.TIMER_UPDATED]: {
    running: boolean;
    accumulatedMs: number;
    startedAt: string | null;
  };
  [SessionEventType.SETTINGS_UPDATED]: Record<string, never>;
  [SessionEventType.SESSION_STARTED]: Record<string, never>;
  [SessionEventType.SESSION_COMPLETED]: Record<string, never>;
}

export type SessionEventPayload<T extends SessionEventType = SessionEventType> =
  SessionEventPayloads[T];

/** An event as it travels over the wire. `seq` is the SSE cursor. */
export interface SessionEventEnvelope<T extends SessionEventType = SessionEventType> {
  readonly seq: number;
  readonly type: T;
  readonly actorId: string | null;
  readonly createdAt: string;
  readonly payload: SessionEventPayloads[T];
}

export type AnySessionEvent = {
  [T in SessionEventType]: SessionEventEnvelope<T>;
}[SessionEventType];

/**
 * How the client reacts to each event.
 *
 * `patch`  - apply the payload straight to the cache (cheap, high frequency)
 * `resync` - re-read the snapshot so the server re-applies redaction and the
 *            client cannot drift (moderator-driven, low frequency)
 */
export type SyncStrategy = 'patch' | 'resync';

export const EVENT_SYNC_STRATEGY: Readonly<Record<SessionEventType, SyncStrategy>> = {
  [SessionEventType.VOTE_SUBMITTED]: 'patch',
  [SessionEventType.VOTE_RETRACTED]: 'patch',
  [SessionEventType.PRESENCE_UPDATED]: 'patch',
  [SessionEventType.ALL_VOTED]: 'patch',

  [SessionEventType.USER_JOINED]: 'resync',
  [SessionEventType.USER_LEFT]: 'resync',
  [SessionEventType.VOTES_REVEALED]: 'resync',
  [SessionEventType.VOTES_RESET]: 'resync',
  [SessionEventType.REVOTE_STARTED]: 'resync',
  [SessionEventType.ESTIMATE_FINALIZED]: 'resync',
  [SessionEventType.STORY_CHANGED]: 'resync',
  [SessionEventType.STORY_CREATED]: 'resync',
  [SessionEventType.STORY_UPDATED]: 'resync',
  [SessionEventType.STORY_DELETED]: 'resync',
  [SessionEventType.STORIES_REORDERED]: 'resync',
  [SessionEventType.STORY_SKIPPED]: 'resync',
  [SessionEventType.TIMER_UPDATED]: 'resync',
  [SessionEventType.SETTINGS_UPDATED]: 'resync',
  [SessionEventType.SESSION_STARTED]: 'resync',
  [SessionEventType.SESSION_COMPLETED]: 'resync',
};

/** Postgres NOTIFY channel. The payload is only a pointer - see publisher.ts. */
export const REALTIME_CHANNEL = 'roarington_poker_events';

export interface RealtimeNotification {
  readonly sessionId: string;
  readonly seq: number;
}

export function isRealtimeNotification(value: unknown): value is RealtimeNotification {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate['sessionId'] === 'string' && typeof candidate['seq'] === 'number'
  );
}
