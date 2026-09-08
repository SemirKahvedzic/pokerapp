import { z } from 'zod';

import { route } from '@/lib/api/handler';
import { RATE_LIMITS } from '@/lib/api/rate-limit';
import { listTrackerSprints } from '@/lib/services/integration.service';

/**
 * The sprints on one board, current and upcoming.
 *
 * Empty for a kanban board, which has none - the caller shows the board and
 * its backlog and says nothing about sprints.
 */
export const GET = route({
  auth: 'required',
  params: z.object({ id: z.cuid() }),
  query: z.object({ boardId: z.string().trim().min(1).max(40) }),
  rateLimit: { name: 'integration:sprints', rule: RATE_LIMITS.integration },
  handler: async ({ actor, params, query }) => ({
    sprints: await listTrackerSprints(actor, params.id, query.boardId),
  }),
});
