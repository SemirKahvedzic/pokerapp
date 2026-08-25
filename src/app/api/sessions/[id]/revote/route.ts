import { route } from '@/lib/api/handler';
import { RATE_LIMITS } from '@/lib/api/rate-limit';
import { startRevote } from '@/lib/services/vote.service';
import { sessionIdParamsSchema } from '@/lib/validation/session';

export const POST = route({
  auth: 'required',
  params: sessionIdParamsSchema,
  rateLimit: { name: 'session:revote', rule: RATE_LIMITS.mutation },
  handler: ({ actor, params }) => startRevote(actor, params.id),
});
