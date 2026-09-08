import { route } from '@/lib/api/handler';
import { RATE_LIMITS } from '@/lib/api/rate-limit';
import { pushSessionEstimates } from '@/lib/services/integration.service';
import { sessionIdParamsSchema } from '@/lib/validation/session';

/**
 * Write this session's agreed estimates back to the tracker.
 *
 * Called by the room once a session has finished, and again by the summary
 * page when a moderator retries. Idempotent: a story whose estimate is
 * already in the tracker is reported as skipped rather than written twice.
 *
 * Answers 200 with a per-story report even when every write failed - the
 * estimates are recorded here regardless, and a 502 would tell the moderator
 * the session did not finish, which is not what happened.
 */
export const POST = route({
  auth: 'required',
  params: sessionIdParamsSchema,
  rateLimit: { name: 'integration:push', rule: RATE_LIMITS.integration },
  handler: ({ actor, params }) => pushSessionEstimates(actor, params.id),
});
