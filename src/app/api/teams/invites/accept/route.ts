import { route } from '@/lib/api/handler';
import { RATE_LIMITS } from '@/lib/api/rate-limit';
import { acceptTeamInvite } from '@/lib/services/team.service';
import { acceptTeamInviteSchema } from '@/lib/validation/team';

export const POST = route({
  auth: 'required',
  body: acceptTeamInviteSchema,
  rateLimit: { name: 'team:invite:accept', rule: RATE_LIMITS.mutation },
  handler: ({ actor, body }) => acceptTeamInvite(actor, body.token),
});
