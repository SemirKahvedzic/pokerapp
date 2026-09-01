'use client';

import {
  ChevronLeft,
  ChevronRight,
  Eye,
  Flag,
  Repeat,
  RotateCcw,
  SkipForward,
} from 'lucide-react';
import * as React from 'react';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import type { SessionSnapshotDto } from '@/lib/session/dto';
import { ESTIMATION_PHASES } from '@/lib/session/state-machine';
import { cn } from '@/lib/utils';

/**
 * Moderator-only controls.
 *
 * Rendered from `viewer.canModerate`, which the server computed - but the
 * server also re-checks every one of these actions, so hiding a button is a
 * courtesy rather than the enforcement.
 *
 * Anything that discards work (reset, re-vote, skip, end session) asks first.
 */

export interface SessionControlsProps {
  snapshot: SessionSnapshotDto;
  pending: boolean;
  onReveal: () => void;
  onReset: () => void;
  onRevote: () => void;
  onSkip: () => void;
  onNavigate: (direction: 'next' | 'previous') => void;
  onComplete: () => void;
}

function ConfirmButton({
  trigger,
  title,
  description,
  confirmLabel,
  onConfirm,
  destructive = false,
}: {
  trigger: React.ReactNode;
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
  destructive?: boolean;
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={onConfirm}
            variant={destructive ? 'destructive' : 'default'}
          >
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function SessionControls({
  snapshot,
  pending,
  onReveal,
  onReset,
  onRevote,
  onSkip,
  onNavigate,
  onComplete,
}: SessionControlsProps) {
  const { phase, currentRound, stories, currentStory } = snapshot;

  const canReveal =
    (phase === ESTIMATION_PHASES.VOTING || phase === ESTIMATION_PHASES.READY_TO_REVEAL) &&
    (currentRound?.voteCount ?? 0) > 0;

  const everyoneVoted = phase === ESTIMATION_PHASES.READY_TO_REVEAL;
  const revealed = phase === ESTIMATION_PHASES.REVEALED;
  const hasVotes = (currentRound?.voteCount ?? 0) > 0;

  const currentIndex = stories.findIndex((story) => story.id === currentStory?.id);
  const atFirst = currentIndex <= 0;
  const atLast = currentIndex === -1 || currentIndex >= stories.length - 1;

  return (
    /*
      Two rows on a phone, one on a laptop. Reveal is the action of the
      moment, so it takes the full width and sits alone; the rest - undo,
      skip, navigation, finish - share the row below it, where none of them
      can be hit by accident on the way to Reveal.
    */
    <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
      <Button
        onClick={onReveal}
        disabled={!canReveal || pending}
        variant={everyoneVoted ? 'default' : 'outline'}
        className={cn('w-full sm:w-auto', everyoneVoted && 'animate-pulse-ring')}
      >
        <Eye />
        Reveal votes
      </Button>

      <div className="flex flex-wrap items-center gap-2">
        {hasVotes && !revealed ? (
          <ConfirmButton
            trigger={
              <Button variant="ghost" disabled={pending}>
                <RotateCcw />
                Reset
              </Button>
            }
            title="Clear the votes for this round?"
            description="Everyone's card is discarded and the round starts again. This cannot be undone."
            confirmLabel="Clear votes"
            onConfirm={onReset}
            destructive
          />
        ) : null}

        {revealed ? (
          <Button variant="outline" onClick={onRevote} disabled={pending}>
            <Repeat />
            Re-vote
          </Button>
        ) : null}

        <ConfirmButton
          trigger={
            <Button variant="ghost" disabled={pending}>
              <SkipForward />
              Skip
            </Button>
          }
          title="Skip this story?"
          description="It will be recorded as skipped and left without an estimate. You can come back to it later."
          confirmLabel="Skip story"
          onConfirm={onSkip}
        />

        <Separator orientation="vertical" className="mx-1 hidden h-6 sm:block" />

        <Button
          variant="outline"
          size="icon"
          onClick={() => onNavigate('previous')}
          disabled={atFirst || pending}
          // Distinct from the "Next story" call to action shown after an
          // estimate is agreed: these two do the same thing but are different
          // affordances, and a screen reader should be able to tell them apart.
          aria-label="Go to previous story"
        >
          <ChevronLeft />
        </Button>
        <Button
          variant="outline"
          size="icon"
          onClick={() => onNavigate('next')}
          disabled={atLast || pending}
          aria-label="Go to next story"
        >
          <ChevronRight />
        </Button>

        <div className="ml-auto">
          <ConfirmButton
            trigger={
              <Button variant="destructive" disabled={pending}>
                <Flag />
                Finish session
              </Button>
            }
            title="Finish this planning session?"
            description="The session closes for everyone, the summary is calculated and no further changes can be made."
            confirmLabel="Finish session"
            onConfirm={onComplete}
            destructive
          />
        </div>
      </div>
    </div>
  );
}
