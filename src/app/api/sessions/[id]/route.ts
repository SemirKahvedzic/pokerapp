import { route } from '@/lib/api/handler';
import { RATE_LIMITS } from '@/lib/api/rate-limit';
import {
  deleteSession,
  getSnapshotForViewer,
  updateSession,
} from '@/lib/services/session.service';
import { sessionIdParamsSchema, updateSessionSchema } from '@/lib/validation/session';

export const GET = route({
  auth: 'required',
  params: sessionIdParamsSchema,
  handler: ({ actor, params }) => getSnapshotForViewer(actor, { id: params.id }),
});

export const PATCH = route({
  auth: 'required',
  params: sessionIdParamsSchema,
  body: updateSessionSchema,
  rateLimit: { name: 'session:update', rule: RATE_LIMITS.mutation },
  handler: ({ actor, params, body }) => updateSession(actor, params.id, body),
});

export const DELETE = route({
  auth: 'required',
  params: sessionIdParamsSchema,
  rateLimit: { name: 'session:delete', rule: RATE_LIMITS.mutation },
  handler: async ({ actor, params }) => {
    await deleteSession(actor, params.id);
    return null;
  },
});
