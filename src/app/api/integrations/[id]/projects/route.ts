import { z } from 'zod';

import { route } from '@/lib/api/handler';
import { RATE_LIMITS } from '@/lib/api/rate-limit';
import { listTrackerProjects } from '@/lib/services/integration.service';

export const GET = route({
  auth: 'required',
  params: z.object({ id: z.cuid() }),
  rateLimit: { name: 'integration:projects', rule: RATE_LIMITS.integration },
  handler: async ({ actor, params }) => ({
    projects: await listTrackerProjects(actor, params.id),
  }),
});
