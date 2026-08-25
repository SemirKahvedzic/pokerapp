import { route } from '@/lib/api/handler';
import { RATE_LIMITS } from '@/lib/api/rate-limit';
import { changePassword } from '@/lib/services/user.service';
import { changePasswordSchema } from '@/lib/validation/auth';

export const POST = route({
  auth: 'required',
  body: changePasswordSchema,
  // Rate limited like a login: this endpoint verifies the current password,
  // so it is an oracle for guessing it.
  rateLimit: { name: 'user:password', rule: RATE_LIMITS.login },
  handler: async ({ actor, body }) => {
    await changePassword(actor, body.currentPassword, body.newPassword);
    return null;
  },
});
