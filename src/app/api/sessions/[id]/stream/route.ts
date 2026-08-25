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
 * Must run on the Node runtime: the notify path holds a Postgres LISTEN
 * connection, which the Edge runtime cannot do.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * How long the platform may keep this function alive, in seconds.
 *
 * This has to exceed REALTIME_STREAM_MAX_MS (50s by default), or the platform
 * kills the stream before it closes itself and every client reconnects on a
 * truncated response instead of a clean boundary. Vercel's default for a Node
 * function is 10s, which would mean a reconnect every ten seconds.
 *
 * 60 is the Hobby ceiling. On Pro you may raise both this and
 * REALTIME_STREAM_MAX_MS for fewer handoffs.
 */
export const maxDuration = 60;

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
