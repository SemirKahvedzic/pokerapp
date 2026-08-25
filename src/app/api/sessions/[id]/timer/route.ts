import { route } from '@/lib/api/handler';
import { RATE_LIMITS } from '@/lib/api/rate-limit';
import { updateTimer } from '@/lib/services/session.service';
import { sessionIdParamsSchema, timerActionSchema } from '@/lib/validation/session';

export const POST = route({
  auth: 'required',
  params: sessionIdParamsSchema,
  body: timerActionSchema,
  rateLimit: { name: 'session:timer', rule: RATE_LIMITS.mutation },
  handler: ({ actor, params, body }) => updateTimer(actor, params.id, body.action),
});
