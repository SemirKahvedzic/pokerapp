import { route } from '@/lib/api/handler';
import { RATE_LIMITS } from '@/lib/api/rate-limit';
import { addTeamMember } from '@/lib/services/team.service';
import { addTeamMemberSchema, teamIdParamsSchema } from '@/lib/validation/team';

export const POST = route({
  auth: 'required',
  params: teamIdParamsSchema,
  body: addTeamMemberSchema,
  rateLimit: { name: 'team:member:add', rule: RATE_LIMITS.mutation },
  handler: ({ actor, params, body }) =>
    addTeamMember(actor, params.id, body.userId, body.role),
});
