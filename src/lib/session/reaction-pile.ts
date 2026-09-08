import type { Reaction } from '../realtime/events';

/**
 * The pile of emoji currently on screen.
 *
 * Pulled out of the room's stream hook so the one rule the whole scheme rests
 * on can be tested without a browser: a reaction is identified by its `id`,
 * and the same id never lands twice. The sender draws their own emoji the
 * moment they click it and the server echoes that same reaction back a few
 * hundred milliseconds later - without the check, every reaction you sent
 * would appear twice on your own screen and once on everybody else's.
 */

/** How many distinct places there are around one avatar. */
export const PILE_SLOTS = 8;

/** A room that discovers the tray must not be able to bury the cards. */
export const MAX_LIVE_REACTIONS = 12;

/**
 * A reaction on screen, with the place in the pile it was given on arrival.
 *
 * The slot is assigned once, when the reaction turns up, and never
 * recalculated. Deriving it from the position in the array instead would look
 * identical until the first one expired - at which point every emoji still on
 * screen would jump one place along.
 */
export interface PiledReaction extends Reaction {
  readonly slot: number;
}

/**
 * Add one reaction to the pile, or leave the pile alone if it is already
 * there.
 *
 * Returns the same array when nothing changes, so React can skip the render.
 */
export function pileUp(
  current: readonly PiledReaction[],
  reaction: Reaction,
): readonly PiledReaction[] {
  if (current.some((entry) => entry.id === reaction.id)) return current;

  /*
   * Five people throwing the same emoji at one person should read as five of
   * them piled around that avatar, not as one emoji with four hidden
   * underneath it. The slot is the count already aimed there.
   */
  const aimedThere = current.filter(
    (entry) => entry.toUserId === reaction.toUserId,
  ).length;

  const live: PiledReaction = { ...reaction, slot: aimedThere % PILE_SLOTS };
  return [...current, live].slice(-MAX_LIVE_REACTIONS);
}
