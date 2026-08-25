import { z } from 'zod';

import { route } from '@/lib/api/handler';
import { RATE_LIMITS } from '@/lib/api/rate-limit';
import { pushEstimateToTracker } from '@/lib/services/integration.service';
import { storyIdParamsSchema } from '@/lib/validation/story';

/** Write an agreed estimate back to the linked tracker issue. */
export const POST = route({
  auth: 'required',
  params: storyIdParamsSchema,
  body: z.object({ integrationId: z.cuid() }),
  rateLimit: { name: 'integration:push', rule: RATE_LIMITS.integration },
  handler: async ({ actor, params, body }) => {
    await pushEstimateToTracker(actor, {
      storyId: params.id,
      integrationId: body.integrationId,
    });
    return null;
  },
});
