'use client';

import { Check, Loader2, RotateCcw } from 'lucide-react';
import * as React from 'react';

import { Button } from '@/components/ui/button';
import type { SessionSnapshotDto } from '@/lib/session/dto';
import { ESTIMATION_PHASES } from '@/lib/session/state-machine';
import { cn } from '@/lib/utils';

import { PokerCard } from './poker-card';

/**
 * The deck at the bottom of the room.
 *
 * Keyboard support is deliberate: in a fast planning session people call out
 * numbers, and typing "5" is quicker than reaching for the mouse.
 */

export interface VotePanelProps {
  snapshot: SessionSnapshotDto;
  pending: boolean;
  onVote: (value: string) => void;
  onRetract: () => void;
}

export function VotePanel({ snapshot, pending, onVote, onRetract }: VotePanelProps) {
  const { settings, currentRound, viewer, phase } = snapshot;

  // WAITING counts as open: the server opens a round on the first vote, so
  // refusing to let anyone cast one would be stricter than the server and
  // would leave the room unable to start.
  const votingOpen =
    phase === ESTIMATION_PHASES.WAITING ||
    phase === ESTIMATION_PHASES.VOTING ||
    phase === ESTIMATION_PHASES.READY_TO_REVEAL;
  const canVote = viewer.canVote && votingOpen;
  const myVote = currentRound?.myVote ?? null;

  // Number keys pick the matching card; Backspace clears.
  React.useEffect(() => {
    if (!canVote) return;

    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      if (event.key === 'Backspace' && myVote) {
        event.preventDefault();
        onRetract();
        return;
      }

      const match = settings.scaleValues.find((value) => value === event.key);
      if (match) {
        event.preventDefault();
        onVote(match);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canVote, myVote, onRetract, onVote, settings.scaleValues]);

  if (!viewer.canVote) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-surface-sunken px-4 py-6 text-center">
        <p className="text-sm text-muted-foreground">
          {viewer.role === 'OBSERVER'
            ? 'You are observing this session. You can follow along but not vote.'
            : 'Join this session as a voter to pick a card.'}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm">
          {myVote ? (
            <span className="inline-flex items-center gap-1.5 font-medium text-success">
              <Check className="size-4" aria-hidden="true" />
              Vote submitted
            </span>
          ) : (
            <span className="text-muted-foreground">
              {votingOpen ? 'Pick your estimate' : 'Voting is closed'}
            </span>
          )}
          {pending ? (
            <Loader2 className="size-3.5 animate-spin text-muted-foreground" />
          ) : null}
        </div>

        {myVote && votingOpen ? (
          <Button variant="ghost" size="sm" onClick={onRetract} disabled={pending}>
            <RotateCcw className="size-3.5" />
            Clear
          </Button>
        ) : null}
      </div>

      <div
        role="radiogroup"
        aria-label="Estimation cards"
        className={cn(
          'flex flex-wrap justify-center gap-2 sm:gap-2.5',
          !votingOpen && 'opacity-60',
        )}
      >
        {settings.scaleValues.map((value) => (
          <PokerCard
            key={value}
            value={value}
            selected={myVote === value}
            disabled={!canVote || pending}
            onSelect={onVote}
          />
        ))}
      </div>
    </div>
  );
}
