import { ParticipantRole, RoundState } from '@/generated/prisma/enums';

import { compareCardValues } from '../estimation/scales';
import {
  calculateRoundStatistics,
  suggestEstimate,
  type CastVote,
} from '../estimation/stats';
import { derivePresence } from '../realtime/presence';
import type {
  ParticipantDto,
  RevealedVoteDto,
  RoundDto,
  RoundHistoryDto,
  UserSummaryDto,
} from './dto';

/**
 * Serialisation and redaction.
 *
 * THE RULE THIS FILE EXISTS TO ENFORCE: a vote's value leaves the server only
 * when its round is REVEALED, with the single exception of the viewer's own
 * vote. Every path that returns round data - the snapshot endpoint, the SSE
 * payloads, the export - goes through `serializeRound`, so hidden voting is a
 * property of the server rather than a promise the UI makes.
 */

export interface UserRow {
  readonly id: string;
  readonly name: string;
  readonly image: string | null;
  readonly isGuest: boolean;
}

export interface VoteRow {
  readonly userId: string;
  readonly value: string;
  readonly numericValue: number | null;
  readonly user: UserRow;
}

export interface RoundRow {
  readonly id: string;
  readonly roundNumber: number;
  readonly state: RoundState;
  readonly startedAt: Date;
  readonly revealedAt: Date | null;
  readonly revealedBy: UserRow | null;
  readonly votes: readonly VoteRow[];
}

export interface ParticipantRow {
  readonly id: string;
  readonly role: ParticipantRole;
  readonly joinedAt: Date;
  readonly lastSeenAt: Date;
  readonly user: UserRow;
}

export interface SerializeRoundContext {
  readonly viewerId: string;
  readonly anonymousVoting: boolean;
  readonly eligibleVoterCount: number;
  readonly scaleValues: readonly string[];
  readonly now?: Date;
}

export function serializeUser(user: UserRow): UserSummaryDto {
  return {
    id: user.id,
    name: user.name,
    image: user.image,
    isGuest: user.isGuest,
  };
}

/**
 * Reveal the cast votes.
 *
 * With anonymous voting the identities are dropped *and* the list is sorted by
 * card value, because leaving it in insertion order would let anyone who
 * watched the "voted" ticks re-attach names to values.
 */
function serializeRevealedVotes(
  votes: readonly VoteRow[],
  anonymousVoting: boolean,
): RevealedVoteDto[] {
  if (!anonymousVoting) {
    return votes.map((vote) => ({
      user: serializeUser(vote.user),
      value: vote.value,
      numericValue: vote.numericValue,
    }));
  }

  return [...votes]
    .sort((a, b) => compareCardValues(a.value, b.value))
    .map((vote) => ({
      user: null,
      value: vote.value,
      numericValue: vote.numericValue,
    }));
}

/**
 * Has this round been revealed?
 *
 * Keyed on `revealedAt`, not on the state, because a round is also CLOSED
 * once the estimate is finalised - and the team must still be able to see the
 * cards that produced that estimate. A round closed *without* being revealed
 * (the story was skipped mid-vote) has no `revealedAt` and stays hidden
 * forever, which is the behaviour we want.
 */
function wasRevealed(round: Pick<RoundRow, 'state' | 'revealedAt'>): boolean {
  return round.revealedAt !== null || round.state === RoundState.REVEALED;
}

export function serializeRound(round: RoundRow, ctx: SerializeRoundContext): RoundDto {
  const isRevealed = wasRevealed(round);

  const votedUserIds = round.votes.map((vote) => vote.userId);
  const myVote = round.votes.find((vote) => vote.userId === ctx.viewerId)?.value ?? null;

  const castVotes: CastVote[] = round.votes.map((vote) => ({
    userId: vote.userId,
    value: vote.value,
  }));

  return {
    id: round.id,
    roundNumber: round.roundNumber,
    state: round.state,
    startedAt: round.startedAt.toISOString(),
    revealedAt: round.revealedAt?.toISOString() ?? null,
    revealedBy: round.revealedBy ? serializeUser(round.revealedBy) : null,
    votedUserIds,
    voteCount: round.votes.length,
    eligibleVoterCount: ctx.eligibleVoterCount,
    myVote,
    // The two fields below are the entire secret. They stay null until reveal.
    votes: isRevealed ? serializeRevealedVotes(round.votes, ctx.anonymousVoting) : null,
    statistics: isRevealed ? calculateRoundStatistics(castVotes) : null,
    suggestedEstimate: isRevealed ? suggestEstimate(castVotes, ctx.scaleValues) : null,
  };
}

/** Past rounds are always revealed, so they carry their values unconditionally. */
export function serializeRoundHistory(
  round: RoundRow,
  anonymousVoting: boolean,
): RoundHistoryDto {
  const castVotes: CastVote[] = round.votes.map((vote) => ({
    userId: vote.userId,
    value: vote.value,
  }));

  const revealed = wasRevealed(round);

  return {
    id: round.id,
    roundNumber: round.roundNumber,
    revealedAt: round.revealedAt?.toISOString() ?? null,
    votes: revealed ? serializeRevealedVotes(round.votes, anonymousVoting) : [],
    statistics: revealed ? calculateRoundStatistics(castVotes) : null,
  };
}

export function serializeParticipant(
  participant: ParticipantRow,
  votedUserIds: ReadonlySet<string>,
  now: Date = new Date(),
): ParticipantDto {
  return {
    id: participant.id,
    user: serializeUser(participant.user),
    role: participant.role,
    joinedAt: participant.joinedAt.toISOString(),
    lastSeenAt: participant.lastSeenAt.toISOString(),
    presence: derivePresence(participant.lastSeenAt, now),
    hasVoted: votedUserIds.has(participant.user.id),
  };
}

/**
 * Who must vote before the round is complete.
 *
 * Observers never count, and neither do participants who have dropped off -
 * otherwise one closed laptop would block the reveal for the whole team.
 */
export function countEligibleVoters(
  participants: readonly ParticipantRow[],
  now: Date = new Date(),
): number {
  return participants.filter(
    (participant) =>
      participant.role !== ParticipantRole.OBSERVER &&
      derivePresence(participant.lastSeenAt, now) !== 'offline',
  ).length;
}
