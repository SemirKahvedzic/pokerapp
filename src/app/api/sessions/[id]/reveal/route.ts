import { route } from '@/lib/api/handler';
import { RATE_LIMITS } from '@/lib/api/rate-limit';
import { revealVotes } from '@/lib/services/vote.service';
import { sessionIdParamsSchema } from '@/lib/validation/session';

export const POST = route({
  auth: 'required',
  params: sessionIdParamsSchema,
  rateLimit: { name: 'session:reveal', rule: RATE_LIMITS.mutation },
  handler: ({ actor, params }) => revealVotes(actor, params.id),
});
