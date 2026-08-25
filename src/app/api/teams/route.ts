import { route } from '@/lib/api/handler';
import { RATE_LIMITS } from '@/lib/api/rate-limit';
import { createTeam, listTeamsForActor } from '@/lib/services/team.service';
import { createTeamSchema } from '@/lib/validation/team';

export const GET = route({
  auth: 'required',
  handler: async ({ actor }) => ({ teams: await listTeamsForActor(actor) }),
});

export const POST = route({
  auth: 'required',
  body: createTeamSchema,
  rateLimit: { name: 'team:create', rule: RATE_LIMITS.mutation },
  status: 201,
  handler: ({ actor, body }) => createTeam(actor, body),
});
