import { z } from 'zod';

import { route } from '@/lib/api/handler';
import { RATE_LIMITS } from '@/lib/api/rate-limit';
import { moveToAdjacentStory, setCurrentStory } from '@/lib/services/story.service';
import { sessionIdParamsSchema } from '@/lib/validation/session';
import { setCurrentStorySchema } from '@/lib/validation/story';

/**
 * Which story the room is looking at. Either jump to a specific story or
 * step to the adjacent one.
 */
const bodySchema = z.union([
  setCurrentStorySchema,
  z.object({ direction: z.enum(['next', 'previous']) }),
]);

export const POST = route({
  auth: 'required',
  params: sessionIdParamsSchema,
  body: bodySchema,
  rateLimit: { name: 'story:navigate', rule: RATE_LIMITS.mutation },
  handler: ({ actor, params, body }) =>
    'direction' in body
      ? moveToAdjacentStory(actor, params.id, body.direction)
      : setCurrentStory(actor, params.id, body.storyId),
});
