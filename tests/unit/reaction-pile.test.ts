import { describe, expect, it } from 'vitest';

import { MAX_LIVE_REACTIONS, PILE_SLOTS, pileUp } from '@/lib/session/reaction-pile';
import type { Reaction } from '@/lib/realtime/events';

/**
 * The pile of emoji on screen.
 *
 * The rule that matters here is identity. A reaction is now drawn twice over:
 * once by the browser that sent it, immediately, and once when the server
 * echoes it back over the stream a few hundred milliseconds later. The `id`
 * is what makes those the same reaction - without the check, everything you
 * threw would appear twice on your own screen.
 */

function reaction(overrides: Partial<Reaction> = {}): Reaction {
  return {
    id: 'r1',
    emoji: '💩',
    fromUserId: 'user-a',
    fromName: 'Alex',
    toUserId: 'user-b',
    sentAt: '2026-09-08T12:00:00.000Z',
    ...overrides,
  };
}

describe('pileUp', () => {
  it('puts a reaction on screen with a slot', () => {
    const piled = pileUp([], reaction());

    expect(piled).toHaveLength(1);
    expect(piled[0]?.slot).toBe(0);
  });

  it("ignores the sender's own echo", () => {
    const own = reaction({ id: 'same-id' });
    const first = pileUp([], own);

    // The stream hands back the very same reaction: same id, so same emoji.
    const second = pileUp(first, { ...own, sentAt: '2026-09-08T12:00:01.000Z' });

    expect(second).toHaveLength(1);
    // And returns the array untouched, so React has nothing to re-render.
    expect(second).toBe(first);
  });

  it('gives each reaction aimed at one person its own place', () => {
    let piled = pileUp([], reaction({ id: 'a' }));
    piled = pileUp(piled, reaction({ id: 'b' }));
    piled = pileUp(piled, reaction({ id: 'c' }));

    expect(piled.map((entry) => entry.slot)).toEqual([0, 1, 2]);
  });

  it('counts only the reactions aimed at the same person', () => {
    let piled = pileUp([], reaction({ id: 'a', toUserId: 'user-b' }));
    piled = pileUp(piled, reaction({ id: 'b', toUserId: 'user-c' }));

    // Two people wearing one emoji each, not one wearing the second.
    expect(piled.map((entry) => entry.slot)).toEqual([0, 0]);
  });

  it('wraps once the places around an avatar run out', () => {
    let piled: ReturnType<typeof pileUp> = [];
    for (let index = 0; index <= PILE_SLOTS; index += 1) {
      piled = pileUp(piled, reaction({ id: `r${index}` }));
    }

    // By the ninth the pile is the point, not the arithmetic.
    expect(piled[PILE_SLOTS]?.slot).toBe(0);
  });

  it('keeps the newest and drops the oldest past the cap', () => {
    let piled: ReturnType<typeof pileUp> = [];
    for (let index = 0; index < MAX_LIVE_REACTIONS + 3; index += 1) {
      piled = pileUp(piled, reaction({ id: `r${index}`, toUserId: `user-${index}` }));
    }

    expect(piled).toHaveLength(MAX_LIVE_REACTIONS);
    expect(piled[0]?.id).toBe('r3');
    expect(piled.at(-1)?.id).toBe(`r${MAX_LIVE_REACTIONS + 2}`);
  });
});
