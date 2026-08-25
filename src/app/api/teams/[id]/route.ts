import { route } from '@/lib/api/handler';
import { RATE_LIMITS } from '@/lib/api/rate-limit';
import { deleteTeam, getTeam, updateTeam } from '@/lib/services/team.service';
import { teamIdParamsSchema, updateTeamSchema } from '@/lib/validation/team';

export const GET = route({
  auth: 'required',
  params: teamIdParamsSchema,
  handler: ({ actor, params }) => getTeam(actor, params.id),
});

export const PATCH = route({
  auth: 'required',
  params: teamIdParamsSchema,
  body: updateTeamSchema,
  rateLimit: { name: 'team:update', rule: RATE_LIMITS.mutation },
  handler: ({ actor, params, body }) => updateTeam(actor, params.id, body),
});

export const DELETE = route({
  auth: 'required',
  params: teamIdParamsSchema,
  rateLimit: { name: 'team:delete', rule: RATE_LIMITS.mutation },
  handler: async ({ actor, params }) => {
    await deleteTeam(actor, params.id);
    return null;
  },
});
