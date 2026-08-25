import { z } from 'zod';

import { StoryPriority } from '@/generated/prisma/enums';

export const storyTitleSchema = z
  .string()
  .trim()
  .min(3, 'Give the story a title')
  .max(300, 'That title is too long');

const storyFields = {
  title: storyTitleSchema,
  description: z.string().trim().max(10_000).nullable().optional(),
  priority: z.enum(StoryPriority).default(StoryPriority.MEDIUM),
  labels: z.array(z.string().trim().min(1).max(40)).max(12).default([]),
  assigneeId: z.cuid().nullable().optional(),
  externalKey: z.string().trim().max(60).nullable().optional(),
  externalUrl: z.url().max(500).nullable().optional(),
};

export const createStorySchema = z.object(storyFields);

/**
 * Two types, because `.default()` makes them genuinely different: the form
 * may omit `priority` and `labels` (input), while everything downstream is
 * guaranteed to have them (output). Conflating the two is what makes
 * react-hook-form resolvers fail to typecheck.
 */
export type CreateStoryFormValues = z.input<typeof createStorySchema>;
export type CreateStoryInput = z.output<typeof createStorySchema>;

/** Bulk add: one paste of a backlog, or an import from a tracker. */
export const createStoriesSchema = z.object({
  stories: z.array(z.object(storyFields)).min(1).max(200),
});

export const updateStorySchema = z
  .object({
    title: storyTitleSchema.optional(),
    description: z.string().trim().max(10_000).nullable().optional(),
    priority: z.enum(StoryPriority).optional(),
    labels: z.array(z.string().trim().min(1).max(40)).max(12).optional(),
    assigneeId: z.cuid().nullable().optional(),
    externalKey: z.string().trim().max(60).nullable().optional(),
    externalUrl: z.url().max(500).nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, { message: 'Nothing to update' });

export type UpdateStoryInput = z.infer<typeof updateStorySchema>;

/**
 * Drag-and-drop reorder. The client sends where the story landed and the
 * server recomputes the fractional position, so two people dragging at once
 * cannot corrupt the ordering.
 */
export const reorderStorySchema = z.object({
  storyId: z.cuid(),
  /** Zero-based index in the visible list after the move. */
  toIndex: z.number().int().min(0),
});

export type ReorderStoryInput = z.infer<typeof reorderStorySchema>;

export const setCurrentStorySchema = z.object({
  storyId: z.cuid().nullable(),
});

export const storyIdParamsSchema = z.object({ id: z.cuid() });
