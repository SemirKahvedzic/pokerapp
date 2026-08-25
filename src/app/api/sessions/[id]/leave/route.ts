import { route } from '@/lib/api/handler';
import { leaveSession } from '@/lib/services/session.service';
import { sessionIdParamsSchema } from '@/lib/validation/session';

export const POST = route({
  auth: 'required',
  params: sessionIdParamsSchema,
  handler: async ({ actor, params }) => {
    await leaveSession(actor, params.id);
    return null;
  },
});
