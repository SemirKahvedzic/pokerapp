import { describe, expect, it } from 'vitest';

import { prisma } from '@/lib/db';
import { touchLastActive } from '@/lib/services/user.service';

import { makeUser } from './factories';

/**
 * When someone was last seen.
 *
 * The admin table's "Last active" column read a value that only ever changed
 * when a password was typed. With a thirty-day JWT session that made it the
 * date of the last sign-in: someone who signed in in August and used the app
 * every day since was reported as last active in August.
 *
 * Both halves are pinned here. It has to move for someone who is around, and
 * it has to stay put in between, because the write sits on a path every page
 * render and every API call goes through.
 */

const MINUTE = 60_000;

async function setLastActive(userId: string, at: Date): Promise<void> {
  await prisma.user.update({ where: { id: userId }, data: { lastActiveAt: at } });
}

async function readLastActive(userId: string): Promise<Date> {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { lastActiveAt: true },
  });
  return user.lastActiveAt;
}

describe('touchLastActive', () => {
  it('moves a stale timestamp up to now', async () => {
    const actor = await makeUser();
    const august = new Date('2026-08-25T09:00:00.000Z');
    await setLastActive(actor.id, august);

    const before = Date.now();
    await touchLastActive(actor.id);
    const after = await readLastActive(actor.id);

    expect(after.getTime()).toBeGreaterThanOrEqual(before);
    expect(after.getTime()).toBeGreaterThan(august.getTime());
  });

  it('leaves a fresh timestamp alone', async () => {
    const actor = await makeUser();
    const aMinuteAgo = new Date(Date.now() - MINUTE);
    await setLastActive(actor.id, aMinuteAgo);

    await touchLastActive(actor.id);

    // Not merely "recent" - the same instant, proving no write happened.
    expect((await readLastActive(actor.id)).getTime()).toBe(aMinuteAgo.getTime());
  });

  it('writes again once the window has passed', async () => {
    const actor = await makeUser();
    const sixMinutesAgo = new Date(Date.now() - 6 * MINUTE);
    await setLastActive(actor.id, sixMinutesAgo);

    await touchLastActive(actor.id);

    expect((await readLastActive(actor.id)).getTime()).toBeGreaterThan(
      sixMinutesAgo.getTime(),
    );
  });

  it('does not fail the request when the user is gone', async () => {
    // Deleted between the token being issued and this request arriving.
    await expect(touchLastActive('cuid-that-does-not-exist')).resolves.toBeUndefined();
  });
});
