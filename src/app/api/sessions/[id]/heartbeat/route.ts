import { route } from '@/lib/api/handler';
import { RATE_LIMITS } from '@/lib/api/rate-limit';
import { recordHeartbeat } from '@/lib/services/session.service';
import { sessionIdParamsSchema } from '@/lib/validation/session';

/**
 * Presence ping from an open room. Deliberately cheap: it usually writes one
 * column and emits no event.
 */
export const POST = route({
  auth: 'required',
  params: sessionIdParamsSchema,
  rateLimit: { name: 'session:heartbeat', rule: RATE_LIMITS.heartbeat },
  handler: ({ actor, params }) => recordHeartbeat(actor, params.id),
});
