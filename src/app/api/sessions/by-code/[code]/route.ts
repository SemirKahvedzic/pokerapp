import { z } from 'zod';

import { NotFoundError } from '@/lib/api/errors';
import { route } from '@/lib/api/handler';
import { RATE_LIMITS } from '@/lib/api/rate-limit';
import { normalizeSessionCode } from '@/lib/auth/session-code';
import { prisma } from '@/lib/db';

/**
 * Resolve a typed join code to a session.
 *
 * Public on purpose - it is how someone with a link or a code finds the room
 * before they have joined it. The response is therefore limited to what the
 * join screen needs, and reveals nothing about the backlog or participants.
 */
export const GET = route({
  auth: 'optional',
  params: z.object({ code: z.string() }),
  rateLimit: { name: 'session:lookup', rule: RATE_LIMITS.joinSession },
  handler: async ({ params }) => {
    const code = normalizeSessionCode(params.code);
    if (!code) throw new NotFoundError('That session code does not look right.');

    const session = await prisma.planningSession.findUnique({
      where: { code },
      select: {
        id: true,
        code: true,
        name: true,
        status: true,
        allowGuests: true,
        allowObservers: true,
        passwordHash: true,
        team: { select: { name: true } },
        _count: { select: { participants: true } },
      },
    });

    if (!session) throw new NotFoundError('This planning session could not be found.');

    return {
      id: session.id,
      code: session.code,
      name: session.name,
      status: session.status,
      teamName: session.team?.name ?? null,
      allowGuests: session.allowGuests,
      allowObservers: session.allowObservers,
      requiresPassword: session.passwordHash !== null,
      participantCount: session._count.participants,
    };
  },
});
