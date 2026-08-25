import { z } from 'zod';

import { ForbiddenError } from '@/lib/api/errors';
import { route } from '@/lib/api/handler';
import { canViewSession } from '@/lib/auth/permissions';
import { createSessionEventStream, resolveCursor } from '@/lib/realtime/stream';
import { loadSessionRecord, toAuthContext } from '@/lib/session/snapshot';
import { sessionIdParamsSchema } from '@/lib/validation/session';

/**
 * Server-sent events for one session.
 *
 * Must run on the Node runtime: the fallback-free path holds a Postgres
 * LISTEN connection, which the Edge runtime cannot do.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  auth: 'required',
  params: sessionIdParamsSchema,
  query: z.object({
    since: z.coerce.number().int().min(0).optional(),
  }),
  handler: async ({ actor, params, query, request }) => {
    const session = await loadSessionRecord({ id: params.id });

    if (!canViewSession(actor, toAuthContext(session, actor.id))) {
      throw new ForbiddenError('Join this session to follow what is happening in it.');
    }

    return createSessionEventStream({
      sessionId: session.id,
      // EventSource resends Last-Event-ID automatically on reconnect, which
      // is what makes replay exact after a dropped connection.
      since: resolveCursor(request.headers.get('last-event-id'), query.since),
      signal: request.signal,
    });
  },
});
