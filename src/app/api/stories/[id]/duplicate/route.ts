import { route } from '@/lib/api/handler';
import { RATE_LIMITS } from '@/lib/api/rate-limit';
import { duplicateStory } from '@/lib/services/story.service';
import { storyIdParamsSchema } from '@/lib/validation/story';

export const POST = route({
  auth: 'required',
  params: storyIdParamsSchema,
  rateLimit: { name: 'story:duplicate', rule: RATE_LIMITS.mutation },
  status: 201,
  handler: ({ actor, params }) => duplicateStory(actor, params.id),
});
