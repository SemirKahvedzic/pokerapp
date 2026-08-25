import { z } from 'zod';

import { route } from '@/lib/api/handler';
import { RATE_LIMITS } from '@/lib/api/rate-limit';
import { importIssues } from '@/lib/services/integration.service';
import { sessionIdParamsSchema } from '@/lib/validation/session';

/** Import selected tracker issues into this session's backlog. */
export const POST = route({
  auth: 'required',
  params: sessionIdParamsSchema,
  body: z.object({
    integrationId: z.cuid(),
    issueKeys: z.array(z.string().trim().min(1).max(60)).min(1).max(100),
  }),
  rateLimit: { name: 'integration:import', rule: RATE_LIMITS.integration },
  handler: ({ actor, params, body }) =>
    importIssues(actor, {
      sessionId: params.id,
      integrationId: body.integrationId,
      issueKeys: body.issueKeys,
    }),
});
