import { z } from 'zod';

import { route } from '@/lib/api/handler';
import { RATE_LIMITS } from '@/lib/api/rate-limit';
import { removeTeamMember, updateTeamMemberRole } from '@/lib/services/team.service';
import { updateTeamMemberSchema } from '@/lib/validation/team';

const paramsSchema = z.object({ id: z.cuid(), userId: z.cuid() });

export const PATCH = route({
  auth: 'required',
  params: paramsSchema,
  body: updateTeamMemberSchema,
  rateLimit: { name: 'team:member:update', rule: RATE_LIMITS.mutation },
  handler: ({ actor, params, body }) =>
    updateTeamMemberRole(actor, params.id, params.userId, body.role),
});

export const DELETE = route({
  auth: 'required',
  params: paramsSchema,
  rateLimit: { name: 'team:member:remove', rule: RATE_LIMITS.mutation },
  handler: ({ actor, params }) => removeTeamMember(actor, params.id, params.userId),
});
