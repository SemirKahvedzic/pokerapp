import { route } from '@/lib/api/handler';
import { RATE_LIMITS } from '@/lib/api/rate-limit';
import { getProfile, updateProfile } from '@/lib/services/user.service';
import { updateProfileSchema } from '@/lib/validation/auth';

export const GET = route({
  auth: 'required',
  handler: ({ actor }) => getProfile(actor.id),
});

export const PATCH = route({
  auth: 'required',
  body: updateProfileSchema,
  rateLimit: { name: 'user:update', rule: RATE_LIMITS.mutation },
  handler: ({ actor, body }) => updateProfile(actor, body),
});
