import { z } from 'zod';

import { route } from '@/lib/api/handler';
import { RATE_LIMITS } from '@/lib/api/rate-limit';
import { listTrackerBoards } from '@/lib/services/integration.service';

/**
 * The boards of a project.
 *
 * A project key is optional: without one the tracker returns every board it
 * can see, which is what a moderator who has not picked a project yet would
 * expect. An empty array means the tracker has no boards to offer.
 */
export const GET = route({
  auth: 'required',
  params: z.object({ id: z.cuid() }),
  query: z.object({ projectKey: z.string().trim().max(40).optional() }),
  rateLimit: { name: 'integration:boards', rule: RATE_LIMITS.integration },
  handler: async ({ actor, params, query }) => ({
    boards: await listTrackerBoards(actor, params.id, query.projectKey),
  }),
});
