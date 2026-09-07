import { route } from '@/lib/api/handler';
import { RATE_LIMITS } from '@/lib/api/rate-limit';
import { createTeamInvite } from '@/lib/services/team.service';
import { teamIdParamsSchema } from '@/lib/validation/team';

/**
 * POST rather than GET even though nothing is stored: the response is a
 * credential, and a credential should never be reachable by following a link.
 */
export const POST = route({
  auth: 'required',
  params: teamIdParamsSchema,
  rateLimit: { name: 'team:invite', rule: RATE_LIMITS.mutation },
  handler: ({ actor, params }) => createTeamInvite(actor, params.id),
});
