import { route } from '@/lib/api/handler';
import { RATE_LIMITS } from '@/lib/api/rate-limit';
import { createSession, listSessionsForActor } from '@/lib/services/session.service';
import { createSessionSchema, listSessionsQuerySchema } from '@/lib/validation/session';

export const GET = route({
  auth: 'required',
  query: listSessionsQuerySchema,
  handler: ({ actor, query }) => listSessionsForActor(actor, query),
});

export const POST = route({
  auth: 'required',
  body: createSessionSchema,
  rateLimit: { name: 'session:create', rule: RATE_LIMITS.mutation },
  status: 201,
  handler: ({ actor, body }) => createSession(actor, body),
});
