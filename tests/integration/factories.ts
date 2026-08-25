import { GlobalRole, TeamRole, type ParticipantRole } from '@/generated/prisma/enums';
import type { AuthenticatedActor } from '@/lib/api/actor';
import { prisma } from '@/lib/db';

/**
 * Test data builders.
 *
 * They return the same `AuthenticatedActor` shape the API layer produces, so
 * integration tests exercise the services exactly as a request would.
 */

let counter = 0;
function unique(prefix: string): string {
  counter += 1;
  return `${prefix}-${counter}`;
}

export async function makeUser(
  overrides: {
    name?: string;
    email?: string | null;
    globalRole?: GlobalRole;
    isGuest?: boolean;
    isActive?: boolean;
  } = {},
): Promise<AuthenticatedActor> {
  const name = overrides.name ?? unique('User');
  const isGuest = overrides.isGuest ?? false;

  const user = await prisma.user.create({
    data: {
      name,
      email:
        overrides.email !== undefined
          ? overrides.email
          : isGuest
            ? null
            : `${unique('user').toLowerCase()}@example.com`,
      globalRole: overrides.globalRole ?? GlobalRole.MEMBER,
      isGuest,
      isActive: overrides.isActive ?? true,
      // A real argon2 hash is not needed: these tests never sign in.
      passwordHash: isGuest ? null : 'not-a-real-hash',
    },
  });

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    image: user.image,
    globalRole: user.globalRole,
    isGuest: user.isGuest,
  };
}

export async function makeTeam(
  lead: AuthenticatedActor,
  members: AuthenticatedActor[] = [],
): Promise<{ id: string; name: string }> {
  const name = unique('Team');
  return prisma.team.create({
    data: {
      name,
      slug: name.toLowerCase(),
      createdById: lead.id,
      members: {
        create: [
          { userId: lead.id, role: TeamRole.LEAD },
          ...members.map((member) => ({ userId: member.id, role: TeamRole.MEMBER })),
        ],
      },
    },
    select: { id: true, name: true },
  });
}

/**
 * Mark a participant as freshly seen.
 *
 * Presence decides who counts towards "everyone has voted", and rows created
 * by a factory can be a few milliseconds old, so tests that care about the
 * eligible count call this to be explicit rather than implicit.
 */
export async function touchPresence(
  sessionId: string,
  userIds: readonly string[],
): Promise<void> {
  await prisma.sessionParticipant.updateMany({
    where: { sessionId, userId: { in: [...userIds] } },
    data: { lastSeenAt: new Date() },
  });
}

/** Force a participant to look offline, e.g. to test that they stop blocking a reveal. */
export async function goOffline(sessionId: string, userId: string): Promise<void> {
  await prisma.sessionParticipant.update({
    where: { sessionId_userId: { sessionId, userId } },
    data: { lastSeenAt: new Date(Date.now() - 10 * 60_000) },
  });
}

export async function participantRole(
  sessionId: string,
  userId: string,
): Promise<ParticipantRole | null> {
  const participant = await prisma.sessionParticipant.findUnique({
    where: { sessionId_userId: { sessionId, userId } },
    select: { role: true },
  });
  return participant?.role ?? null;
}

/** Read the raw event log, which the SSE stream replays from. */
export async function readEvents(sessionId: string) {
  return prisma.sessionEvent.findMany({
    where: { sessionId },
    orderBy: { seq: 'asc' },
    select: { seq: true, type: true, actorId: true, payload: true },
  });
}
