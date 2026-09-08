import { auth } from '@/auth';

import type { Actor } from '../auth/permissions';
import { prisma } from '../db';
import { touchLastActive } from '../services/user.service';
import { UnauthorizedError } from './errors';

/**
 * Resolving the caller.
 *
 * The JWT is only trusted for "who is this". Role and account status are read
 * from the database on every request, so revoking admin or deactivating an
 * account applies at once instead of when the token expires. It costs one
 * primary-key lookup.
 */

export interface AuthenticatedActor extends Actor {
  readonly name: string;
  readonly email: string | null;
  readonly image: string | null;
}

export async function getActor(): Promise<AuthenticatedActor | null> {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return null;

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      image: true,
      globalRole: true,
      isGuest: true,
      isActive: true,
    },
  });

  // Deleted or deactivated between issuing the token and now.
  if (!user || !user.isActive) return null;

  // This request is the evidence that they are still around, and it is the
  // only evidence there is: the session is a JWT that lasts thirty days, so
  // nothing else asks the database about someone between signing in and
  // signing out.
  await touchLastActive(userId);

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    image: user.image,
    globalRole: user.globalRole,
    isGuest: user.isGuest,
  };
}

export async function requireActor(): Promise<AuthenticatedActor> {
  const actor = await getActor();
  if (!actor) throw new UnauthorizedError();
  return actor;
}
