import { route } from '@/lib/api/handler';
import { RATE_LIMITS } from '@/lib/api/rate-limit';
import { joinSession } from '@/lib/services/session.service';
import { joinSessionSchema, sessionIdParamsSchema } from '@/lib/validation/session';

export const POST = route({
  auth: 'required',
  params: sessionIdParamsSchema,
  body: joinSessionSchema,
  rateLimit: { name: 'session:join', rule: RATE_LIMITS.joinSession },
  handler: ({ actor, params, body }) => joinSession(actor, { id: params.id }, body),
});
