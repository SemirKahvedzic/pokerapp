import { z } from 'zod';

import { route } from '@/lib/api/handler';
import { RATE_LIMITS } from '@/lib/api/rate-limit';
import { searchTrackerIssues } from '@/lib/services/integration.service';

export const GET = route({
  auth: 'required',
  params: z.object({ id: z.cuid() }),
  query: z.object({
    projectKey: z.string().trim().max(40).optional(),
    query: z.string().trim().max(200).optional(),
    unestimatedOnly: z.coerce.boolean().optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
  }),
  rateLimit: { name: 'integration:issues', rule: RATE_LIMITS.integration },
  handler: async ({ actor, params, query }) => ({
    issues: await searchTrackerIssues(actor, params.id, query),
  }),
});
