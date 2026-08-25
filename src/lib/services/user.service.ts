import { GlobalRole } from '@/generated/prisma/enums';

import { ConflictError, ForbiddenError, NotFoundError } from '../api/errors';
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES } from '../audit/actions';
import { recordAudit } from '../audit/log';
import { hashPassword, verifyPassword } from '../auth/password';
import { isAdmin, type Actor } from '../auth/permissions';
import { prisma } from '../db';
import type { RegisterInput } from '../validation/auth';

/**
 * Accounts.
 *
 * Registration is open (this is an internal tool), but the very first account
 * to be created becomes the administrator so the instance is never left with
 * nobody able to administer it.
 */

export interface PublicUserDto {
  id: string;
  name: string;
  email: string | null;
  image: string | null;
  globalRole: GlobalRole;
  isActive: boolean;
  isGuest: boolean;
  createdAt: string;
  lastActiveAt: string;
}

function toPublicUser(user: {
  id: string;
  name: string;
  email: string | null;
  image: string | null;
  globalRole: GlobalRole;
  isActive: boolean;
  isGuest: boolean;
  createdAt: Date;
  lastActiveAt: Date;
}): PublicUserDto {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    image: user.image,
    globalRole: user.globalRole,
    isActive: user.isActive,
    isGuest: user.isGuest,
    createdAt: user.createdAt.toISOString(),
    lastActiveAt: user.lastActiveAt.toISOString(),
  };
}

export async function registerUser(input: RegisterInput): Promise<PublicUserDto> {
  const existing = await prisma.user.findUnique({
    where: { email: input.email },
    select: { id: true },
  });

  if (existing) {
    // Deliberately the same wording the form shows for any registration
    // failure, so this endpoint is not a membership oracle.
    throw new ConflictError('That email address cannot be used to register.');
  }

  const passwordHash = await hashPassword(input.password);

  // Bootstrap: the first real account administers the instance.
  const realUserCount = await prisma.user.count({ where: { isGuest: false } });
  const globalRole = realUserCount === 0 ? GlobalRole.ADMIN : GlobalRole.MEMBER;

  const user = await prisma.$transaction(async (tx) => {
    const created = await tx.user.create({
      data: {
        name: input.name,
        email: input.email,
        passwordHash,
        globalRole,
      },
    });

    await recordAudit(tx, {
      actorId: created.id,
      action: AUDIT_ACTIONS.USER_REGISTERED,
      entityType: AUDIT_ENTITY_TYPES.USER,
      entityId: created.id,
      // No password material of any kind.
      metadata: { globalRole },
    });

    return created;
  });

  return toPublicUser(user);
}

export async function getProfile(userId: string): Promise<PublicUserDto> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new NotFoundError('That account could not be found.');
  return toPublicUser(user);
}

export async function updateProfile(
  actor: Actor,
  input: { name?: string; image?: string | null },
): Promise<PublicUserDto> {
  const user = await prisma.user.update({
    where: { id: actor.id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.image !== undefined ? { image: input.image } : {}),
    },
  });
  return toPublicUser(user);
}

export async function changePassword(
  actor: Actor,
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  const user = await prisma.user.findUnique({
    where: { id: actor.id },
    select: { passwordHash: true },
  });

  if (!user?.passwordHash) {
    throw new ConflictError('This account does not sign in with a password.');
  }

  const matches = await verifyPassword(user.passwordHash, currentPassword);
  if (!matches) throw new ForbiddenError('Your current password is not correct.');

  await prisma.user.update({
    where: { id: actor.id },
    data: { passwordHash: await hashPassword(newPassword) },
  });
}

// ---------------------------------------------------------------------------
// Administration
// ---------------------------------------------------------------------------

export async function listUsers(
  actor: Actor,
  options: { search?: string; includeGuests?: boolean } = {},
): Promise<PublicUserDto[]> {
  if (!isAdmin(actor)) throw new ForbiddenError('Administrator access is required.');

  const users = await prisma.user.findMany({
    where: {
      ...(options.includeGuests ? {} : { isGuest: false }),
      ...(options.search
        ? {
            OR: [
              { name: { contains: options.search, mode: 'insensitive' } },
              { email: { contains: options.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    },
    orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
    take: 200,
  });

  return users.map(toPublicUser);
}

export async function setUserActive(
  actor: Actor,
  userId: string,
  isActive: boolean,
): Promise<PublicUserDto> {
  if (!isAdmin(actor)) throw new ForbiddenError('Administrator access is required.');
  if (userId === actor.id && !isActive) {
    throw new ConflictError('You cannot deactivate your own account.');
  }

  const user = await prisma.$transaction(async (tx) => {
    const updated = await tx.user.update({ where: { id: userId }, data: { isActive } });
    await recordAudit(tx, {
      actorId: actor.id,
      action: isActive ? AUDIT_ACTIONS.USER_REACTIVATED : AUDIT_ACTIONS.USER_DEACTIVATED,
      entityType: AUDIT_ENTITY_TYPES.USER,
      entityId: userId,
    });
    return updated;
  });

  return toPublicUser(user);
}

export async function setUserRole(
  actor: Actor,
  userId: string,
  globalRole: GlobalRole,
): Promise<PublicUserDto> {
  if (!isAdmin(actor)) throw new ForbiddenError('Administrator access is required.');

  if (userId === actor.id && globalRole !== GlobalRole.ADMIN) {
    throw new ConflictError('You cannot remove your own administrator access.');
  }

  // Never leave the instance without an administrator.
  if (globalRole === GlobalRole.MEMBER) {
    const admins = await prisma.user.count({
      where: { globalRole: GlobalRole.ADMIN, isActive: true },
    });
    if (admins <= 1) {
      throw new ConflictError('There must always be at least one administrator.');
    }
  }

  const user = await prisma.$transaction(async (tx) => {
    const updated = await tx.user.update({ where: { id: userId }, data: { globalRole } });
    await recordAudit(tx, {
      actorId: actor.id,
      action: AUDIT_ACTIONS.USER_ROLE_CHANGED,
      entityType: AUDIT_ENTITY_TYPES.USER,
      entityId: userId,
      metadata: { globalRole },
    });
    return updated;
  });

  return toPublicUser(user);
}
