import { route } from '@/lib/api/handler';
import { getSessionSummary } from '@/lib/services/summary.service';
import { sessionIdParamsSchema } from '@/lib/validation/session';

export const GET = route({
  auth: 'required',
  params: sessionIdParamsSchema,
  handler: ({ actor, params }) => getSessionSummary(actor, { id: params.id }),
});
