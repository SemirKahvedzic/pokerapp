'use client';

import { Eye, EyeOff, Users } from 'lucide-react';
import * as React from 'react';

import { UserAvatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import type { LiveReaction, SendReaction } from '@/hooks/use-session-stream';
import type { SessionSnapshotDto } from '@/lib/session/dto';
import { seatAngles, seatsAround } from '@/lib/session/seating';
import { ESTIMATION_PHASES } from '@/lib/session/state-machine';
import { cn } from '@/lib/utils';

import { PresenceDot } from './participant-list';
import { RevealCard } from './poker-card';
import { PokerTable } from './poker-table';
import { ReactionFlight, ReactionTray, type SeatPoint } from './reactions';

/**
 * The round table: everyone seated around the felt, their card in front of
 * them, flipping over on reveal.
 *
 * The other layout is the working one - it fits a phone, a narrow window and
 * twelve people. This one is for the meeting room: a projector, a handful of
 * people, and a shape everyone recognises. It shows exactly the same state
 * from exactly the same snapshot; nothing about voting changes.
 *
 * Below `md` it hands over to that layout rather than shrinking the table.
 * Six seats around an ellipse on a 390px screen is a diagram of a table, not
 * a table, and the cards end up too small to read.
 */

export interface SessionTableProps {
  snapshot: SessionSnapshotDto;
  /** Absent when this deployment cannot deliver reactions. */
  onSendReaction?: SendReaction;
  /** Reactions currently on screen, aimed at anyone. */
  reactions?: readonly LiveReaction[];
}

/**
 * How far the seats and the cards sit from the centre, in percent.
 *
 * The vertical radius is much the tighter of the two, and the table is a wide
 * ellipse as a result. The seat at the bottom is the one nearest the deck of
 * cards below the table, which is sticky and overlays whatever is under it -
 * anything past a third of the way down had its name cut off by it.
 */
const SEAT_RADIUS = { x: 43, y: 34 };
const CARD_RADIUS = { x: 26, y: 15 };

/*
 * The two rings are set by the gap between them, and the tight direction is
 * vertical: the seats at the top and bottom of a wide ellipse are the ones
 * whose card ends up under their chin. Measured in the browser rather than
 * guessed - at the original radii those two cards touched the avatar, and
 * pulling the ring in buys that room from the neighbouring cards, so both
 * numbers were checked together.
 */

/**
 * The cards share their owners angles, which is what keeps each card in front
 * of the right person - and it also means they crowd where the ellipse is
 * tightest, at its two ends. A full table spreads them sideways, where there
 * is more perimeter to go round, and shrinks them a little: that combination
 * is what keeps ten cards clear of ten avatars and of each other at once.
 */
const CARD_RADIUS_CROWDED = { x: 34, y: 18 };
const CROWDED_CARD_SCALE = 0.78;

/** Past this many people, each seat needs less room to stay clear of the next. */
const CROWDED_FROM = 9;

export function SessionTable({ snapshot, onSendReaction, reactions }: SessionTableProps) {
  const { participants, currentRound, phase, settings } = snapshot;

  const revealed =
    phase === ESTIMATION_PHASES.REVEALED || phase === ESTIMATION_PHASES.FINALIZED;

  // Observers have no card, so they have no seat - they stand behind it.
  const voters = participants.filter((participant) => participant.role !== 'OBSERVER');
  const observers = participants.filter((participant) => participant.role === 'OBSERVER');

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

  const valueByUserId = new Map<string, string>();
  if (revealed && !settings.anonymousVoting && currentRound?.votes) {
    for (const vote of currentRound.votes) {
      if (vote.user) valueByUserId.set(vote.user.id, vote.value);
    }
  }

  /*
   * Anonymous voting puts the cards in the middle of the table instead of in
   * front of a person. The server has already stripped the identities; laying
   * the cards out by seat would invite the room to work them out from who was
   * sitting where.
   */
  const anonymousValues =
    revealed && settings.anonymousVoting
      ? (currentRound?.votes ?? []).map((vote) => vote.value)
      : [];

  /*
   * One set of angles, two rings: a card always sits between its owner and
   * the middle of the table. Spaced by distance along the perimeter rather
   * than by angle - see `seating.ts` for why that matters once ten people are
   * around a wide ellipse.
   */
  const angles = seatAngles(voters.length, SEAT_RADIUS);
  const seats = seatsAround(voters.length, SEAT_RADIUS, angles);
  const crowded = voters.length >= CROWDED_FROM;

  /*
   * Where each person is sitting, for reactions to fly between. Observers are
   * absent on purpose: they have no seat, so whatever they throw comes from
   * the middle of the table.
   */
  const seatByUserId = new Map<string, SeatPoint>();
  voters.forEach((participant, index) => {
    const seat = seats[index];
    if (seat) seatByUserId.set(participant.user.id, seat);
  });
  const cards = seatsAround(
    voters.length,
    crowded ? CARD_RADIUS_CROWDED : CARD_RADIUS,
    angles,
  );

  return (
    <>
      <div className="md:hidden">
        <PokerTable snapshot={snapshot} />
      </div>

      {/*
        Two boxes, not one. The deck of cards below the table is sticky, so it
        overlays whatever it covers - and the seat at the bottom of an ellipse
        is exactly what it reaches first. A margin does not help, because the
        deck is pinned to the viewport rather than following the flow. So the
        padding here reserves the space, and the inner box is what the seats
        are positioned against: everything lands above the deck instead of
        under it, at any window height.
      */}
      <section aria-label="Voting table" className="hidden pb-8 md:block">
        {/*
          A wide, shallow ellipse with a ceiling on its height. Sixteen by ten
          was a table taller than the space between the story and the deck, so
          the bottom seat sat under the deck however the radii were tuned - and
          a real card table is a long oval anyway.
        */}
        <div className="relative aspect-[7/3] max-h-96 w-full">
          {/* The felt. An ellipse rather than a rounded rectangle: a round table
            has no head, which is the point of sitting around one. */}
          <div
            className={cn(
              'absolute inset-x-[16%] inset-y-[26%] rounded-[50%]',
              'border-2 border-table-border bg-table',
              'shadow-[inset_0_2px_24px_rgba(0,0,0,0.28)]',
            )}
          />

          {/* What the table is doing, in the middle where a dealer would stand. */}
          <div className="absolute inset-x-[26%] top-1/2 flex -translate-y-1/2 flex-col items-center gap-2 text-center">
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
                    {voteCount} of {eligible} voted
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

            {voters.length === 0 ? (
              <p className="max-w-[16rem] text-xs text-muted-foreground">
                Nobody has joined this session yet. Share the invite link to get started.
              </p>
            ) : null}

            {anonymousValues.length > 0 ? (
              <ul className="flex flex-wrap justify-center gap-2">
                {anonymousValues.map((value, index) => (
                  <li key={`${value}-${index}`}>
                    <RevealCard value={value} revealed hasVoted index={index} size="sm" />
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          {/* One card on the felt and one person outside it, per seat. */}
          {voters.map((participant, index) => {
            const seat = seats[index]!;
            const card = cards[index]!;
            const hasVoted = participant.hasVoted;

            return (
              <React.Fragment key={participant.id}>
                {!settings.anonymousVoting ? (
                  <div
                    /*
                     * `preserve-3d` is not decoration here. A transformed
                     * ancestor flattens the 3D context underneath it, and a
                     * flattened flip shows the back of the card at 180 degrees
                     * instead of the face - which is exactly what the reveal
                     * looked like before this: everyone's card still face down
                     * while the side panel showed their numbers.
                     */
                    className="preserve-3d absolute"
                    style={{
                      left: `${card.left}%`,
                      top: `${card.top}%`,
                      transform: `translate(-50%, -50%) rotate(${card.tilt}deg) scale(${
                        crowded ? CROWDED_CARD_SCALE : 1
                      })`,
                    }}
                  >
                    <RevealCard
                      value={valueByUserId.get(participant.user.id) ?? null}
                      revealed={revealed}
                      hasVoted={hasVoted}
                      index={index}
                      size="sm"
                    />
                  </div>
                ) : null}

                <div
                  className={cn(
                    'absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1',
                    crowded ? 'w-16' : 'w-24',
                  )}
                  style={{ left: `${seat.left}%`, top: `${seat.top}%` }}
                >
                  <span className="relative">
                    {/*
                      Somebody's seat is where you aim an emoji at them: the
                      avatar is the target as well as the picture, so there is
                      no extra button to find and nothing to explain.
                    */}
                    {onSendReaction ? (
                      <ReactionTray
                        onSend={(emoji) =>
                          onSendReaction({ emoji, toUserId: participant.user.id })
                        }
                        toName={participant.user.name}
                      >
                        <button
                          type="button"
                          aria-label={`Send a reaction to ${participant.user.name}`}
                          className="rounded-full transition-transform hover:scale-110"
                        >
                          <UserAvatar
                            name={participant.user.name}
                            image={participant.user.image}
                            className={cn(
                              crowded ? 'size-7 ring-2' : 'size-9 ring-2',
                              hasVoted ? 'ring-primary' : 'ring-border',
                            )}
                          />
                        </button>
                      </ReactionTray>
                    ) : (
                      <UserAvatar
                        name={participant.user.name}
                        image={participant.user.image}
                        className={cn(
                          crowded ? 'size-7 ring-2' : 'size-9 ring-2',
                          hasVoted ? 'ring-primary' : 'ring-border',
                        )}
                      />
                    )}
                    <PresenceDot presence={participant.presence} />
                  </span>
                  <span
                    className={cn(
                      'w-full truncate text-center text-xs',
                      hasVoted ? 'font-medium text-foreground' : 'text-muted-foreground',
                    )}
                    title={participant.user.name}
                  >
                    {participant.user.name}
                  </span>
                </div>
              </React.Fragment>
            );
          })}

          {/*
            One layer over the whole table rather than a burst inside each
            seat: an emoji travelling from one person to another needs both
            ends in the same coordinate space, and a seat only knows where it
            is. Anything aimed at the room lands in the middle of the felt.
          */}
          <ReactionFlight
            reactions={reactions ?? []}
            seatOf={(userId) => seatByUserId.get(userId) ?? null}
          />

          {observers.length > 0 ? (
            <p className="absolute inset-x-0 -bottom-8 truncate text-center text-xs text-muted-foreground">
              Watching: {observers.map((observer) => observer.user.name).join(', ')}
            </p>
          ) : null}
        </div>
      </section>
    </>
  );
}
