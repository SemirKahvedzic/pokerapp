import { route } from '@/lib/api/handler';
import { RATE_LIMITS } from '@/lib/api/rate-limit';
import { registerUser } from '@/lib/services/user.service';
import { registerSchema } from '@/lib/validation/auth';

export const POST = route({
  auth: 'public',
  body: registerSchema,
  rateLimit: { name: 'register', rule: RATE_LIMITS.register },
  status: 201,
  handler: async ({ body }) => {
    const user = await registerUser(body);
    // Signing in is a separate step, so the response carries no credentials.
    return { id: user.id, name: user.name, email: user.email };
  },
});
