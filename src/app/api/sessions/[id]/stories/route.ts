import { z } from 'zod';

import { route } from '@/lib/api/handler';
import { RATE_LIMITS } from '@/lib/api/rate-limit';
import { getSnapshotForViewer } from '@/lib/services/session.service';
import { createStories, createStory } from '@/lib/services/story.service';
import { sessionIdParamsSchema } from '@/lib/validation/session';
import { createStoriesSchema, createStorySchema } from '@/lib/validation/story';

export const GET = route({
  auth: 'required',
  params: sessionIdParamsSchema,
  handler: async ({ actor, params }) => {
    const snapshot = await getSnapshotForViewer(actor, { id: params.id });
    return { stories: snapshot.stories };
  },
});

/** Accepts a single story or a batch, so one endpoint covers both flows. */
const createBodySchema = z.union([createStorySchema, createStoriesSchema]);

export const POST = route({
  auth: 'required',
  params: sessionIdParamsSchema,
  body: createBodySchema,
  rateLimit: { name: 'story:create', rule: RATE_LIMITS.mutation },
  status: 201,
  handler: async ({ actor, params, body }) => {
    if ('stories' in body) {
      return createStories(actor, params.id, body.stories);
    }
    return createStory(actor, params.id, body);
  },
});
