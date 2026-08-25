import { z } from 'zod';

import { route } from '@/lib/api/handler';
import { RATE_LIMITS } from '@/lib/api/rate-limit';
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES } from '@/lib/audit/actions';
import { recordAuditSafely } from '@/lib/audit/log';
import {
  getSessionSummary,
  summaryToCsv,
  summaryToPdf,
} from '@/lib/services/summary.service';
import { sessionIdParamsSchema } from '@/lib/validation/session';

/**
 * Download the session results.
 *
 * The filename uses the session code rather than its name so that exports
 * from differently-named sessions never collide in a downloads folder.
 */
export const GET = route({
  auth: 'required',
  params: sessionIdParamsSchema,
  query: z.object({ format: z.enum(['csv', 'pdf']).default('csv') }),
  rateLimit: { name: 'session:export', rule: RATE_LIMITS.export },
  handler: async ({ actor, params, query }) => {
    const summary = await getSessionSummary(actor, { id: params.id });

    await recordAuditSafely({
      actorId: actor.id,
      action: AUDIT_ACTIONS.SESSION_EXPORTED,
      entityType: AUDIT_ENTITY_TYPES.SESSION,
      entityId: params.id,
      sessionId: params.id,
      metadata: { format: query.format },
    });

    const filename = `${summary.session.code}-results`;

    if (query.format === 'pdf') {
      const pdf = await summaryToPdf(summary);
      return new Response(pdf as BodyInit, {
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `attachment; filename="${filename}.pdf"`,
        },
      });
    }

    return new Response(summaryToCsv(summary), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}.csv"`,
      },
    });
  },
});
