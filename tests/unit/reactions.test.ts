import { describe, expect, it } from 'vitest';

import {
  isReactionEmoji,
  isReactionNotification,
  REACTIONS,
} from '@/lib/realtime/events';

/**
 * The two guards that stand between a reaction and everybody's screen.
 *
 * A reaction is the one thing in this app that travels from one person's click
 * to every other person's screen without being written down or looked at
 * again. Both ends of that path are guarded here: what the server accepts from
 * a client, and what a client accepts from the notification channel.
 */

describe('isReactionEmoji', () => {
  it('accepts every emoji the tray offers', () => {
    for (const reaction of REACTIONS) {
      expect(isReactionEmoji(reaction.emoji)).toBe(true);
    }
  });

  it('refuses anything else', () => {
    // The set is closed on purpose: a free text field delivered to everyone's
    // screen is a graffiti wall, not a reaction.
    expect(isReactionEmoji('🖕')).toBe(false);
    expect(isReactionEmoji('👍👍')).toBe(false);
    expect(isReactionEmoji('<script>alert(1)</script>')).toBe(false);
    expect(isReactionEmoji('')).toBe(false);
    expect(isReactionEmoji(42)).toBe(false);
    expect(isReactionEmoji(null)).toBe(false);
  });
});

describe('isReactionNotification', () => {
  const valid = {
    sessionId: 'cm1session',
    reaction: {
      id: 'b3f1',
      emoji: '🎉',
      fromUserId: 'cm1alex',
      fromName: 'Alex Johnson',
      toUserId: 'cm1sarah',
      sentAt: '2026-09-08T12:00:00.000Z',
    },
  };

  it('accepts a well-formed notification', () => {
    expect(isReactionNotification(valid)).toBe(true);
  });

  it('accepts one aimed at the whole table', () => {
    expect(
      isReactionNotification({
        ...valid,
        reaction: { ...valid.reaction, toUserId: null },
      }),
    ).toBe(true);
  });

  it('refuses a payload missing anything it needs', () => {
    for (const field of ['id', 'emoji', 'fromUserId', 'fromName', 'sentAt'] as const) {
      const reaction: Record<string, unknown> = { ...valid.reaction };
      delete reaction[field];
      expect(isReactionNotification({ ...valid, reaction })).toBe(false);
    }

    expect(isReactionNotification({ reaction: valid.reaction })).toBe(false);
    expect(isReactionNotification({ ...valid, reaction: null })).toBe(false);
    expect(isReactionNotification('not an object')).toBe(false);
    expect(isReactionNotification(null)).toBe(false);
  });

  it('refuses a target that is not an id or null', () => {
    // Undefined is not the same as "the whole table": the sender either aimed
    // at somebody or explicitly at nobody.
    expect(
      isReactionNotification({
        ...valid,
        reaction: { ...valid.reaction, toUserId: undefined },
      }),
    ).toBe(false);
  });
});
