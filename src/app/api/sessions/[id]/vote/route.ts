import { route } from '@/lib/api/handler';
import { RATE_LIMITS } from '@/lib/api/rate-limit';
import { retractVote, submitVote } from '@/lib/services/vote.service';
import { sessionIdParamsSchema, voteSchema } from '@/lib/validation/session';

export const POST = route({
  auth: 'required',
  params: sessionIdParamsSchema,
  body: voteSchema,
  rateLimit: { name: 'session:vote', rule: RATE_LIMITS.vote },
  handler: ({ actor, params, body }) => submitVote(actor, params.id, body.value),
});

export const DELETE = route({
  auth: 'required',
  params: sessionIdParamsSchema,
  rateLimit: { name: 'session:vote', rule: RATE_LIMITS.vote },
  handler: async ({ actor, params }) => ({
    seq: await retractVote(actor, params.id),
  }),
});
