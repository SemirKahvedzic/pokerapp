import { z } from 'zod';

import { BadRequestError } from '@/lib/api/errors';
import { route } from '@/lib/api/handler';
import { RATE_LIMITS } from '@/lib/api/rate-limit';
import { GlobalRole } from '@/generated/prisma/enums';
import { setUserActive, setUserRole } from '@/lib/services/user.service';

const bodySchema = z
  .object({
    isActive: z.boolean().optional(),
    globalRole: z.enum(GlobalRole).optional(),
  })
  .refine((data) => data.isActive !== undefined || data.globalRole !== undefined, {
    message: 'Nothing to update',
  });

export const PATCH = route({
  auth: 'required',
  params: z.object({ id: z.cuid() }),
  body: bodySchema,
  rateLimit: { name: 'admin:user:update', rule: RATE_LIMITS.mutation },
  handler: async ({ actor, params, body }) => {
    // Applied in sequence rather than in one call, so each change is audited
    // as its own action.
    let updated = null;
    if (body.globalRole !== undefined) {
      updated = await setUserRole(actor, params.id, body.globalRole);
    }
    if (body.isActive !== undefined) {
      updated = await setUserActive(actor, params.id, body.isActive);
    }
    if (!updated) throw new BadRequestError('Nothing to update.');
    return updated;
  },
});
