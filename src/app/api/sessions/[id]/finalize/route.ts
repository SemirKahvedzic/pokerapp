import { route } from '@/lib/api/handler';
import { RATE_LIMITS } from '@/lib/api/rate-limit';
import { finalizeEstimate } from '@/lib/services/vote.service';
import { finalizeSchema, sessionIdParamsSchema } from '@/lib/validation/session';

export const POST = route({
  auth: 'required',
  params: sessionIdParamsSchema,
  body: finalizeSchema,
  rateLimit: { name: 'session:finalize', rule: RATE_LIMITS.mutation },
  handler: ({ actor, params, body }) => finalizeEstimate(actor, params.id, body.estimate),
});
