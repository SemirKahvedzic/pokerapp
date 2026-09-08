import { route } from '@/lib/api/handler';
import { listAllIntegrations } from '@/lib/services/integration.service';

/**
 * Every connected tracker, with the person it belongs to.
 *
 * Separate from `/api/integrations`, which is personal: that one answers "what
 * may I use", this one answers "what exists". The service refuses anyone who
 * is not an administrator.
 */
export const GET = route({
  auth: 'required',
  handler: async ({ actor }) => ({ integrations: await listAllIntegrations(actor) }),
});
