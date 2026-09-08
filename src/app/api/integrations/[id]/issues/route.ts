import { z } from 'zod';

import { route } from '@/lib/api/handler';
import { RATE_LIMITS } from '@/lib/api/rate-limit';
import { searchTrackerIssues } from '@/lib/services/integration.service';

/**
 * Browse a tracker's issues.
 *
 * `boardId` narrows to one team's board within a project, and `scope` to a
 * part of it. The flat query string is folded into the union the tracker
 * contract takes, so "sprint" without a sprint id is rejected here rather
 * than reaching a provider that would have to guess.
 */
export const GET = route({
  auth: 'required',
  params: z.object({ id: z.cuid() }),
  query: z
    .object({
      projectKey: z.string().trim().max(40).optional(),
      boardId: z.string().trim().max(40).optional(),
      scope: z.enum(['board', 'backlog', 'sprint']).optional(),
      sprintId: z.string().trim().max(40).optional(),
      query: z.string().trim().max(200).optional(),
      /**
       * Comma-separated type names, in the tracker's own words. A list rather
       * than one name because a team that estimates stories and tasks
       * together should not need two searches; the dialog sends one today.
       */
      issueTypes: z
        .string()
        .trim()
        .max(200)
        .optional()
        .transform((value) =>
          value
            ? value
                .split(',')
                .map((name) => name.trim())
                .filter(Boolean)
            : undefined,
        ),
      unestimatedOnly: z.coerce.boolean().optional(),
      limit: z.coerce.number().int().min(1).max(100).optional(),
    })
    .refine((value) => value.scope !== 'sprint' || Boolean(value.sprintId), {
      message: 'sprintId is required when scope is "sprint"',
      path: ['sprintId'],
    })
    .refine((value) => !value.scope || Boolean(value.boardId), {
      message: 'scope only means something with a boardId',
      path: ['scope'],
    }),
  rateLimit: { name: 'integration:issues', rule: RATE_LIMITS.integration },
  handler: async ({ actor, params, query }) => {
    const { boardId, scope, sprintId, ...rest } = query;

    return {
      issues: await searchTrackerIssues(actor, params.id, {
        ...rest,
        ...(boardId
          ? {
              board: {
                id: boardId,
                scope:
                  scope === 'sprint' && sprintId
                    ? { kind: 'sprint' as const, sprintId }
                    : scope === 'backlog'
                      ? { kind: 'backlog' as const }
                      : { kind: 'board' as const },
              },
            }
          : {}),
      }),
    };
  },
});
