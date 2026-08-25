import { z } from 'zod';

import { route } from '@/lib/api/handler';
import { listUsers } from '@/lib/services/user.service';

export const GET = route({
  auth: 'required',
  query: z.object({
    search: z.string().trim().max(80).optional(),
    includeGuests: z.coerce.boolean().optional(),
  }),
  handler: async ({ actor, query }) => ({
    users: await listUsers(actor, {
      search: query.search,
      includeGuests: query.includeGuests ?? false,
    }),
  }),
});
