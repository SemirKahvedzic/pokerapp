import { route } from '@/lib/api/handler';
import { RATE_LIMITS } from '@/lib/api/rate-limit';
import { completeSession } from '@/lib/services/session.service';
import { sessionIdParamsSchema } from '@/lib/validation/session';

export const POST = route({
  auth: 'required',
  params: sessionIdParamsSchema,
  rateLimit: { name: 'session:complete', rule: RATE_LIMITS.mutation },
  handler: ({ actor, params }) => completeSession(actor, params.id),
});
