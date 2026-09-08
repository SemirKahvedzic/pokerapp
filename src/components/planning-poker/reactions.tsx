'use client';

import { useMutation } from '@tanstack/react-query';
import * as React from 'react';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { toast } from '@/components/ui/toaster';
import { ApiError } from '@/lib/api/client';
import type { LiveReaction } from '@/hooks/use-session-stream';
import { REACTIONS } from '@/lib/realtime/events';
import { cn } from '@/lib/utils';

/**
 * Throwing an emoji across the table, and catching one.
 *
 * Reactions are never stored: the server hands them to whoever is connected
 * and forgets them. So there is no list to render and no history to page
 * through - each one appears where it was aimed, floats up and is gone. What
 * lives here is the tray for sending and the burst for receiving.
 */

export interface ReactionTrayProps {
  /**
   * Throws one. Shows it here before the server has confirmed it, so the
   * tray has nothing to wait for and nothing to disable.
   */
  onSend: (emoji: string) => Promise<void>;
  /** The name shown in the tray's heading, for a targeted reaction. */
  toName?: string;
  children: React.ReactNode;
}

export function ReactionTray({ onSend, toName, children }: ReactionTrayProps) {
  const [open, setOpen] = React.useState(false);

  const send = useMutation({
    mutationFn: (emoji: string) => onSend(emoji),
    onError: (error: unknown) => {
      // A 409 means this deployment cannot deliver reactions at all, which the
      // room already knows - so anything reaching here is worth a word.
      toast.error(
        error instanceof ApiError ? error.message : 'That reaction did not send.',
      );
    },
  });

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align="center" className="w-auto p-2">
        <p className="px-1 pb-2 text-xs text-muted-foreground">
          {toName ? `Send to ${toName}` : 'Send to the table'}
        </p>
        <div className="grid grid-cols-3 gap-1">
          {REACTIONS.map((reaction) => (
            <button
              key={reaction.emoji}
              type="button"
              title={reaction.label}
              aria-label={reaction.label}
              /*
               * Deliberately never disabled while a send is in flight. The
               * request takes a few hundred milliseconds, and disabling the
               * buttons for that long meant reopening the tray to throw a
               * second emoji found every button dead - the delay people
               * complained about was this, not the emoji.
               */
              onClick={() => {
                send.mutate(reaction.emoji);
                setOpen(false);
              }}
              className={cn(
                'flex size-9 items-center justify-center rounded-md text-lg',
                'transition-colors hover:bg-muted focus-visible:bg-muted',
              )}
            >
              {reaction.emoji}
            </button>
          ))}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Where the nth reaction aimed at one person sits, relative to their avatar.
 *
 * A cluster above and around the head rather than a neat ring: five of the
 * same emoji thrown at once should look like a heap somebody is wearing, which
 * is the joke, where a ring would read as a user interface. Pixels rather than
 * percentages, because an avatar is the same size whatever the table is.
 *
 * Slots wrap once they run out, so the ninth reaction shares a place with the
 * first - by then the pile is the point and not the arithmetic.
 */
const PILE_OFFSETS: ReadonlyArray<{ readonly dx: number; readonly dy: number }> = [
  { dx: 0, dy: 0 },
  { dx: -25, dy: 3 },
  { dx: 25, dy: 3 },
  { dx: -14, dy: -22 },
  { dx: 14, dy: -22 },
  { dx: 0, dy: -42 },
  { dx: -34, dy: -18 },
  { dx: 34, dy: -18 },
];

function pileOffset(slot: number) {
  return PILE_OFFSETS[slot % PILE_OFFSETS.length] ?? { dx: 0, dy: 0 };
}

/** A seat, as a percentage of the table container. */
export interface SeatPoint {
  readonly left: number;
  readonly top: number;
}

export interface ReactionFlightProps {
  reactions: readonly LiveReaction[];
  /** Where each person is sitting. Anyone missing throws from the middle. */
  seatOf: (userId: string) => SeatPoint | null;
}

/**
 * Reactions crossing the table, from the person who sent one to the person it
 * was aimed at.
 *
 * Rendered as one layer over the whole table rather than inside a seat: a
 * flight needs both ends in the same coordinate space, and a seat only knows
 * where it is. The arc is a lifted midpoint - a straight line between two
 * seats on the same side of the table would slide along the rim and read as a
 * glitch rather than a throw.
 *
 * Somebody not at the table - an observer, or a moderator who has left their
 * seat - throws from the middle of the felt, which is the only honest place
 * for "from nowhere in particular".
 */
export function ReactionFlight({ reactions, seatOf }: ReactionFlightProps) {
  if (reactions.length === 0) return null;

  const CENTRE: SeatPoint = { left: 50, top: 50 };

  return (
    <span aria-live="polite" className="pointer-events-none absolute inset-0 z-20">
      {reactions.map((reaction) => {
        const from = seatOf(reaction.fromUserId) ?? CENTRE;
        const to = (reaction.toUserId ? seatOf(reaction.toUserId) : CENTRE) ?? CENTRE;
        const pile = pileOffset(reaction.slot);

        /*
         * Lift the midpoint towards the centre of the table, so the emoji
         * travels over the felt instead of skimming the seats between the two
         * people.
         */
        const mid = {
          left: (from.left + to.left) / 2 + (50 - (from.left + to.left) / 2) * 0.5,
          top: (from.top + to.top) / 2 + (50 - (from.top + to.top) / 2) * 0.5,
        };

        return (
          <span
            key={reaction.id}
            // Sits just above the seat rather than on top of it: the emoji is
            // for the person, and covering their face with it defeats that.
            className="reaction-fly absolute -translate-x-1/2 -translate-y-[135%] text-3xl select-none"
            style={
              {
                '--fly-from-x': `${from.left}%`,
                '--fly-from-y': `${from.top}%`,
                '--fly-mid-x': `${mid.left}%`,
                '--fly-mid-y': `${mid.top}%`,
                '--fly-to-x': `${to.left}%`,
                '--fly-to-y': `${to.top}%`,
                '--fly-dx': `${pile.dx}px`,
                '--fly-dy': `${pile.dy}px`,
              } as React.CSSProperties
            }
          >
            {reaction.emoji}
            <span className="sr-only">{` from ${reaction.fromName}`}</span>
          </span>
        );
      })}
    </span>
  );
}

export interface ReactionBurstProps {
  /** Only the ones aimed here: filtered by the caller, which knows the seat. */
  reactions: readonly LiveReaction[];
  className?: string;
}

/**
 * How much of the table's cluster to use in a list row.
 *
 * The same shape, tightened: the offsets were measured against a seat with a
 * table's worth of space around it, and a row in the sidebar is 44 pixels
 * tall.
 */
const LIST_PILE_SCALE = 0.7;

/**
 * The emoji people threw, stacked on the person they were thrown at.
 *
 * Anchored on the avatar rather than above it. In a vertical list "above" is
 * somebody else's row - the emoji looked like it had landed on the person
 * sitting one line up, which for a 💩 is worse than a cosmetic problem.
 *
 * `pointer-events-none` throughout: a reaction floating over a row must never
 * take the click meant for what is underneath it.
 */
export function ReactionBurst({ reactions, className }: ReactionBurstProps) {
  if (reactions.length === 0) return null;

  return (
    <span
      aria-live="polite"
      className={cn('pointer-events-none absolute top-1/2 left-1/2 z-20', className)}
    >
      {reactions.map((reaction) => (
        <span
          key={reaction.id}
          className="reaction-float absolute bottom-0 left-0 -translate-x-1/2 text-xl select-none"
          style={{
            // The same cluster the table uses, so a pile-up looks like a
            // pile-up in either layout.
            marginLeft: `${pileOffset(reaction.slot).dx * LIST_PILE_SCALE}px`,
            marginBottom: `${-pileOffset(reaction.slot).dy * LIST_PILE_SCALE}px`,
          }}
        >
          {reaction.emoji}
          <span className="sr-only">{` from ${reaction.fromName}`}</span>
        </span>
      ))}
    </span>
  );
}
