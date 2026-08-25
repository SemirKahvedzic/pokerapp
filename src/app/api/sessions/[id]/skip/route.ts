import { route } from '@/lib/api/handler';
import { RATE_LIMITS } from '@/lib/api/rate-limit';
import { skipStory } from '@/lib/services/vote.service';
import { sessionIdParamsSchema } from '@/lib/validation/session';

export const POST = route({
  auth: 'required',
  params: sessionIdParamsSchema,
  rateLimit: { name: 'session:skip', rule: RATE_LIMITS.mutation },
  handler: ({ actor, params }) => skipStory(actor, params.id),
});
