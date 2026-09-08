'use client';

import { Eye, EyeOff, Users } from 'lucide-react';
import * as React from 'react';

import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import type { SessionSnapshotDto } from '@/lib/session/dto';
import { ESTIMATION_PHASES } from '@/lib/session/state-machine';
import { cn } from '@/lib/utils';

import { RevealCard } from './poker-card';

/**
 * The table: one face-down card per voter, flipping over on reveal.
 *
 * This is the component that visibly enforces the product's core promise, so
 * it renders from `votedUserIds` and `votes` exactly as the server sent them.
 * There is no local store of "what I saw someone pick".
 */

export interface PokerTableProps {
  snapshot: SessionSnapshotDto;
}

export function PokerTable({ snapshot }: PokerTableProps) {
  const { participants, currentRound, phase, settings } = snapshot;

  const revealed =
    phase === ESTIMATION_PHASES.REVEALED || phase === ESTIMATION_PHASES.FINALIZED;

  // Observers do not get a seat at the table - they have no card to show.
  const voters = participants.filter((participant) => participant.role !== 'OBSERVER');

  const voteCount = currentRound?.voteCount ?? 0;
  /*
   * Never fewer than the votes already in: presence decays while a round is
   * open, so a room where six people voted and then closed their laptops
   * reports one eligible voter and reads "6 of 1 voted" - and hands Progress a
   * value of 600, which Radix rejects outright. Somebody who has voted was
   * eligible when they did.
   */
  const eligible = Math.max(currentRound?.eligibleVoterCount ?? voters.length, voteCount);
  const everyoneVoted = eligible > 0 && voteCount >= eligible;

  /**
   * Map a voter to their revealed value.
   *
   * With anonymous voting the server strips the identities, so the table
   * shows the cards without names rather than pretending to know who is who.
   * Left unmemoised deliberately: the React Compiler handles it, and a manual
   * useMemo here blocks it from doing so.
   */
  const valueByUserId = new Map<string, string>();
  if (revealed && currentRound?.votes) {
    for (const vote of currentRound.votes) {
      if (vote.user) valueByUserId.set(vote.user.id, vote.value);
    }
  }

  const anonymousValues =
    revealed && settings.anonymousVoting
      ? (currentRound?.votes ?? []).map((vote) => vote.value)
      : [];

  return (
    <section
      aria-label="Voting table"
      className="rounded-2xl border border-table-border bg-table p-5 sm:p-6"
    >
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          {revealed ? (
            <Eye className="size-4 text-muted-foreground" aria-hidden="true" />
          ) : (
            <EyeOff className="size-4 text-muted-foreground" aria-hidden="true" />
          )}
          <p className="text-sm font-medium">
            {revealed ? (
              'Votes revealed'
            ) : everyoneVoted ? (
              <span className="text-success">Everyone has voted</span>
            ) : (
              <>
                {voteCount} of {eligible} participant{eligible === 1 ? '' : 's'} voted
              </>
            )}
          </p>
        </div>

        {settings.anonymousVoting ? (
          <Badge variant="muted" className="gap-1">
            <Users className="size-3" />
            Anonymous
          </Badge>
        ) : null}
      </header>

      {!revealed ? (
        <Progress
          value={eligible === 0 ? 0 : (voteCount / eligible) * 100}
          className="mb-6 h-1.5"
          indicatorClassName={everyoneVoted ? 'bg-success' : undefined}
          aria-label={`${voteCount} of ${eligible} votes cast`}
        />
      ) : null}

      {voters.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">
          Nobody has joined this session yet. Share the invite link to get started.
        </p>
      ) : settings.anonymousVoting && revealed ? (
        <ul className="flex flex-wrap justify-center gap-3">
          {anonymousValues.map((value, index) => (
            <li key={`${value}-${index}`} className="flex flex-col items-center gap-2">
              <RevealCard value={value} revealed hasVoted index={index} />
              <span className="text-xs text-muted-foreground">Anonymous</span>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="flex flex-wrap justify-center gap-3 sm:gap-4">
          {voters.map((participant, index) => {
            const hasVoted = participant.hasVoted;
            return (
              <li
                key={participant.id}
                className="flex w-16 flex-col items-center gap-2 sm:w-[4.5rem]"
              >
                <RevealCard
                  value={valueByUserId.get(participant.user.id) ?? null}
                  revealed={revealed}
                  hasVoted={hasVoted}
                  index={index}
                />
                <span
                  className={cn(
                    'w-full truncate text-center text-xs',
                    hasVoted ? 'font-medium text-foreground' : 'text-muted-foreground',
                  )}
                  title={participant.user.name}
                >
                  {participant.user.name}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
