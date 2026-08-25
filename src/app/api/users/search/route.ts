import { z } from 'zod';

import { route } from '@/lib/api/handler';
import { searchAssignableUsers } from '@/lib/services/team.service';

/** Directory lookup for the "add member" and "assignee" pickers. */
export const GET = route({
  auth: 'required',
  query: z.object({ q: z.string().trim().max(80).optional() }),
  handler: async ({ actor, query }) => ({
    users: await searchAssignableUsers(actor, query.q ?? ''),
  }),
});
