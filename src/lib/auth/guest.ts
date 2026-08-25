import { GlobalRole, SessionStatus } from '@/generated/prisma/enums';

import { prisma } from '../db';
import { env } from '../env';
import { GUEST_NAME_RULES } from './constants';
import { verifyPassword } from './password';
import { normalizeSessionCode } from './session-code';

/**
 * Guest access.
 *
 * A guest is a real `users` row flagged `isGuest`, not a parallel identity
 * type. That keeps every foreign key (votes, participants, audit entries)
 * simple and means the room needs no special case for "a participant who
 * isn't a user". Guests have no email and no password, so the row can never
 * be signed into again once the browser session ends.
 */

export interface GuestCredentials {
  readonly code: string;
  readonly displayName: string;
  readonly password?: string | undefined;
}

export interface GuestIdentity {
  readonly id: string;
  readonly name: string;
  readonly globalRole: GlobalRole;
  readonly isGuest: true;
}

/**
 * Validate the join attempt and mint a guest identity.
 *
 * Returns null for every failure mode - wrong code, wrong password, guests
 * disabled - so the sign-in form cannot be used to probe which session codes
 * exist or which of them are password protected.
 */
export async function authorizeGuest(
  credentials: GuestCredentials,
): Promise<GuestIdentity | null> {
  if (!env().ALLOW_GUEST_ACCESS) return null;

  const code = normalizeSessionCode(credentials.code);
  if (code === null) return null;

  const displayName = credentials.displayName.trim();
  if (
    displayName.length < GUEST_NAME_RULES.minLength ||
    displayName.length > GUEST_NAME_RULES.maxLength
  ) {
    return null;
  }

  const session = await prisma.planningSession.findUnique({
    where: { code },
    select: { id: true, status: true, allowGuests: true, passwordHash: true },
  });

  if (!session) return null;
  if (!session.allowGuests) return null;
  if (
    session.status === SessionStatus.COMPLETED ||
    session.status === SessionStatus.CANCELLED
  ) {
    return null;
  }

  if (session.passwordHash !== null) {
    if (!credentials.password) return null;
    const passwordMatches = await verifyPassword(
      session.passwordHash,
      credentials.password,
    );
    if (!passwordMatches) return null;
  }

  const guest = await prisma.user.create({
    data: {
      name: displayName,
      isGuest: true,
      email: null,
      passwordHash: null,
      globalRole: GlobalRole.MEMBER,
    },
    select: { id: true, name: true },
  });

  return {
    id: guest.id,
    name: guest.name,
    globalRole: GlobalRole.MEMBER,
    isGuest: true,
  };
}

/**
 * Remove guest accounts that never joined anything and are older than a day.
 *
 * Every abandoned join form leaves a row behind, so without this the table
 * grows without bound. Guests that did participate are retained, because
 * deleting them would cascade away the votes of a real historical session.
 */
export async function pruneStaleGuests(olderThan: Date): Promise<number> {
  const result = await prisma.user.deleteMany({
    where: {
      isGuest: true,
      createdAt: { lt: olderThan },
      participations: { none: {} },
    },
  });
  return result.count;
}
