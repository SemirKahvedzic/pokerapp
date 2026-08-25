import { route } from '@/lib/api/handler';
import { RATE_LIMITS } from '@/lib/api/rate-limit';
import { reorderStory } from '@/lib/services/story.service';
import { sessionIdParamsSchema } from '@/lib/validation/session';
import { reorderStorySchema } from '@/lib/validation/story';

export const POST = route({
  auth: 'required',
  params: sessionIdParamsSchema,
  body: reorderStorySchema,
  rateLimit: { name: 'story:reorder', rule: RATE_LIMITS.mutation },
  handler: ({ actor, params, body }) => reorderStory(actor, params.id, body),
});
