import { z } from 'zod';

import { route } from '@/lib/api/handler';
import { RATE_LIMITS } from '@/lib/api/rate-limit';
import { IntegrationProvider } from '@/generated/prisma/enums';
import { connectIntegration, listIntegrations } from '@/lib/services/integration.service';

const connectSchema = z.object({
  provider: z.enum(IntegrationProvider).default(IntegrationProvider.JIRA),
  name: z.string().trim().min(2).max(80),
  baseUrl: z.url().max(300),
  accountEmail: z.email().max(255),
  /** Sent once over HTTPS, then encrypted at rest and never returned. */
  apiToken: z.string().min(8).max(500),
  teamId: z.cuid().nullable().default(null),
  defaultProjectKey: z.string().trim().max(40).nullable().optional(),
});

export const GET = route({
  auth: 'required',
  handler: async ({ actor }) => ({ integrations: await listIntegrations(actor) }),
});

export const POST = route({
  auth: 'required',
  body: connectSchema,
  rateLimit: { name: 'integration:connect', rule: RATE_LIMITS.integration },
  status: 201,
  handler: ({ actor, body }) => connectIntegration(actor, body),
});
