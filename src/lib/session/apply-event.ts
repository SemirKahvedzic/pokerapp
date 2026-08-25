import { SessionEventType } from '@/generated/prisma/enums';

import { EVENT_SYNC_STRATEGY, type AnySessionEvent } from '../realtime/events';
import { derivePresence } from '../realtime/presence';
import type { ParticipantDto, SessionSnapshotDto } from './dto';
import { derivePhase } from './state-machine';

/**
 * Applying a realtime event to the client's cached snapshot.
 *
 * Pure, so it can be tested without a browser, and idempotent in two
 * independent ways:
 *
 *  1. Events with `seq <= snapshot.seq` are ignored outright. Replay after a
 *     reconnect therefore costs nothing and cannot double-apply.
 *  2. Payloads carry absolute values (`voteCount: 3`) rather than deltas
 *     (`+1`), so even a mis-ordered application converges on the truth.
 *
 * Only the high-frequency events are patched here. Anything structural is
 * marked `resync`, and the caller re-reads the snapshot so that per-viewer
 * redaction stays server-side.
 */

export type ApplyResult =
  | { readonly kind: 'patched'; readonly snapshot: SessionSnapshotDto }
  | { readonly kind: 'resync' }
  | { readonly kind: 'ignored' };

function withParticipants(
  snapshot: SessionSnapshotDto,
  update: (participant: ParticipantDto) => ParticipantDto,
): ParticipantDto[] {
  return snapshot.participants.map(update);
}

function recomputePhase(
  snapshot: SessionSnapshotDto,
  voteCount: number,
  eligibleVoterCount: number,
): SessionSnapshotDto['phase'] {
  if (!snapshot.currentStory || !snapshot.currentRound) return snapshot.phase;
  return derivePhase({
    storyStatus: snapshot.currentStory.status,
    roundState: snapshot.currentRound.state,
    castVoteCount: voteCount,
    eligibleVoterCount,
  });
}

export function applyEvent(
  snapshot: SessionSnapshotDto,
  event: AnySessionEvent,
): ApplyResult {
  // Already reflected in this snapshot - the replay guard.
  if (event.seq <= snapshot.seq) return { kind: 'ignored' };

  if (EVENT_SYNC_STRATEGY[event.type] === 'resync') return { kind: 'resync' };

  switch (event.type) {
    case SessionEventType.VOTE_SUBMITTED: {
      const { userId, voteCount, eligibleVoterCount, roundId } = event.payload;
      // A vote for a round we are not showing means our story is stale.
      if (snapshot.currentRound?.id !== roundId) return { kind: 'resync' };

      const votedUserIds = snapshot.currentRound.votedUserIds.includes(userId)
        ? snapshot.currentRound.votedUserIds
        : [...snapshot.currentRound.votedUserIds, userId];

      return {
        kind: 'patched',
        snapshot: {
          ...snapshot,
          seq: event.seq,
          participants: withParticipants(snapshot, (participant) =>
            participant.user.id === userId
              ? { ...participant, hasVoted: true }
              : participant,
          ),
          currentRound: {
            ...snapshot.currentRound,
            votedUserIds,
            voteCount,
            eligibleVoterCount,
          },
          phase: recomputePhase(snapshot, voteCount, eligibleVoterCount),
        },
      };
    }

    case SessionEventType.VOTE_RETRACTED: {
      const { userId, voteCount, eligibleVoterCount, roundId } = event.payload;
      if (snapshot.currentRound?.id !== roundId) return { kind: 'resync' };

      return {
        kind: 'patched',
        snapshot: {
          ...snapshot,
          seq: event.seq,
          participants: withParticipants(snapshot, (participant) =>
            participant.user.id === userId
              ? { ...participant, hasVoted: false }
              : participant,
          ),
          currentRound: {
            ...snapshot.currentRound,
            votedUserIds: snapshot.currentRound.votedUserIds.filter(
              (id) => id !== userId,
            ),
            voteCount,
            eligibleVoterCount,
            // Only the viewer's own retraction clears their card.
            myVote:
              userId === snapshot.viewer.userId ? null : snapshot.currentRound.myVote,
          },
          phase: recomputePhase(snapshot, voteCount, eligibleVoterCount),
        },
      };
    }

    case SessionEventType.PRESENCE_UPDATED: {
      const { userId, lastSeenAt } = event.payload;
      const seen = new Date(lastSeenAt);

      return {
        kind: 'patched',
        snapshot: {
          ...snapshot,
          seq: event.seq,
          participants: withParticipants(snapshot, (participant) =>
            participant.user.id === userId
              ? { ...participant, lastSeenAt, presence: derivePresence(seen) }
              : participant,
          ),
        },
      };
    }

    case SessionEventType.ALL_VOTED: {
      const { roundId, voteCount } = event.payload;
      if (snapshot.currentRound?.id !== roundId) return { kind: 'resync' };

      return {
        kind: 'patched',
        snapshot: {
          ...snapshot,
          seq: event.seq,
          currentRound: { ...snapshot.currentRound, voteCount },
          phase: recomputePhase(
            snapshot,
            voteCount,
            snapshot.currentRound.eligibleVoterCount,
          ),
        },
      };
    }

    default:
      // Any event whose strategy is not `patch` is handled above; reaching
      // here means a new event type was added without a decision, so ask the
      // server rather than silently dropping it.
      return { kind: 'resync' };
  }
}

/**
 * Fold a replayed batch, stopping at the first event that needs the server.
 * Returns the patched snapshot so far plus whether a resync is still owed.
 */
export function applyEvents(
  snapshot: SessionSnapshotDto,
  events: readonly AnySessionEvent[],
): { snapshot: SessionSnapshotDto; needsResync: boolean } {
  let current = snapshot;

  for (const event of events) {
    const result = applyEvent(current, event);
    if (result.kind === 'resync') return { snapshot: current, needsResync: true };
    if (result.kind === 'patched') current = result.snapshot;
  }

  return { snapshot: current, needsResync: false };
}
