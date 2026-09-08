import { z } from 'zod';

import { route } from '@/lib/api/handler';
import { RATE_LIMITS } from '@/lib/api/rate-limit';
import { isReactionEmoji } from '@/lib/realtime/events';
import { sendReaction } from '@/lib/services/session.service';
import { sessionIdParamsSchema } from '@/lib/validation/session';

/**
 * Throw an emoji across the table.
 *
 * Nothing is stored: the notification is the delivery, so whoever is looking
 * sees it and nobody else ever will. Answers 204 because there is no resulting
 * state to return - and 409 where the deployment cannot deliver reactions at
 * all, which the room asks about up front so the tray is absent rather than
 * broken.
 *
 * The emoji is checked against the closed set rather than sanitised. A free
 * text field delivered to everyone's screen is a graffiti wall, and the tray
 * only offers eight anyway.
 */
export const POST = route({
  auth: 'required',
  params: sessionIdParamsSchema,
  body: z.object({
    emoji: z.string().refine(isReactionEmoji, 'Not one of the offered reactions'),
    /** Null aims it at the whole table rather than at one person. */
    toUserId: z.cuid().nullable().default(null),
    /**
     * The sender's own id for this reaction, so the copy they already have on
     * screen and the one coming back over the stream are recognisably the
     * same. Optional: a caller that does not care gets one from the server.
     */
    id: z.uuid().optional(),
  }),
  rateLimit: { name: 'session:reaction', rule: RATE_LIMITS.reaction },
  handler: async ({ actor, params, body }) => {
    await sendReaction(actor, params.id, body);
    return null;
  },
});
