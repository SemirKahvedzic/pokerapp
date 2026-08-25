import { z } from 'zod';

import { route } from '@/lib/api/handler';
import { RATE_LIMITS } from '@/lib/api/rate-limit';
import { disconnectIntegration } from '@/lib/services/integration.service';

export const DELETE = route({
  auth: 'required',
  params: z.object({ id: z.cuid() }),
  rateLimit: { name: 'integration:disconnect', rule: RATE_LIMITS.integration },
  handler: async ({ actor, params }) => {
    await disconnectIntegration(actor, params.id);
    return null;
  },
});
