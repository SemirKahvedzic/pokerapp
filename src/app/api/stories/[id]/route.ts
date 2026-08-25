import { route } from '@/lib/api/handler';
import { RATE_LIMITS } from '@/lib/api/rate-limit';
import { deleteStory, updateStory } from '@/lib/services/story.service';
import { storyIdParamsSchema, updateStorySchema } from '@/lib/validation/story';

export const PATCH = route({
  auth: 'required',
  params: storyIdParamsSchema,
  body: updateStorySchema,
  rateLimit: { name: 'story:update', rule: RATE_LIMITS.mutation },
  handler: ({ actor, params, body }) => updateStory(actor, params.id, body),
});

export const DELETE = route({
  auth: 'required',
  params: storyIdParamsSchema,
  rateLimit: { name: 'story:delete', rule: RATE_LIMITS.mutation },
  handler: async ({ actor, params }) => {
    await deleteStory(actor, params.id);
    return null;
  },
});
