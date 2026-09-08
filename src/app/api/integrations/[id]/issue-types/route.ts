import { z } from 'zod';

import { route } from '@/lib/api/handler';
import { RATE_LIMITS } from '@/lib/api/rate-limit';
import { listTrackerIssueTypes } from '@/lib/services/integration.service';

/**
 * The issue types of one project, sub-tasks left out.
 *
 * Per project rather than per instance: a team-managed project defines its
 * own, so the instance-wide list would offer types this project cannot hold.
 * An empty array means the tracker has no such concept and the picker hides.
 */
export const GET = route({
  auth: 'required',
  params: z.object({ id: z.cuid() }),
  query: z.object({ projectKey: z.string().trim().min(1).max(40) }),
  rateLimit: { name: 'integration:issue-types', rule: RATE_LIMITS.integration },
  handler: async ({ actor, params, query }) => ({
    issueTypes: await listTrackerIssueTypes(actor, params.id, query.projectKey),
  }),
});
