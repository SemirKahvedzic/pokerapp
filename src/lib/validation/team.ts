import { z } from 'zod';

import { TeamRole } from '@/generated/prisma/enums';

export const teamNameSchema = z
  .string()
  .trim()
  .min(2, 'Give the team a name')
  .max(80, 'That name is too long');

export const createTeamSchema = z.object({
  name: teamNameSchema,
  description: z.string().trim().max(500).nullable().optional(),
  /** Optional initial roster, so a team is usable straight after creation. */
  memberIds: z.array(z.cuid()).max(100).default([]),
});

export type CreateTeamInput = z.infer<typeof createTeamSchema>;

export const updateTeamSchema = z
  .object({
    name: teamNameSchema.optional(),
    description: z.string().trim().max(500).nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, { message: 'Nothing to update' });

export const addTeamMemberSchema = z.object({
  userId: z.cuid(),
  role: z.enum(TeamRole).default(TeamRole.MEMBER),
});

export const updateTeamMemberSchema = z.object({
  role: z.enum(TeamRole),
});

export const teamIdParamsSchema = z.object({ id: z.cuid() });

/**
 * The token is opaque here: its own verifier decides whether it is real.
 * The bound is only to keep a megabyte of nonsense out of the handler.
 */
export const acceptTeamInviteSchema = z.object({
  token: z.string().min(1).max(512),
});
