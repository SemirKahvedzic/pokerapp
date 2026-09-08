import { z } from 'zod';

import {
  EstimationScaleType,
  ParticipantRole,
  SessionStatus,
  SessionView,
  TimerMode,
} from '@/generated/prisma/enums';

import { CUSTOM_SCALE_LIMITS, normalizeCustomValues } from '../estimation/scales';

/**
 * A session password, or none - where a blank field counts as none.
 *
 * An `<input>` that has been focused and left alone holds `''`, not
 * `undefined`. With `min(4).optional()` that empty string was neither absent
 * nor valid: clicking into the optional password field and typing nothing made
 * the form unsubmittable and the resolver sent the moderator straight back to
 * the field they had deliberately left blank.
 *
 * So blank means absent, which is the same rule `stripBlanks` applies to a
 * blank environment variable. The minimum still holds for anything actually
 * typed - this is about "nothing", not about letting "ab" through.
 */
const optionalSessionPassword = z
  .string()
  .trim()
  // Whitespace is not a password either, and trimming first means "   " and
  // "" reach the same place.
  .transform((value) => (value === '' ? null : value))
  .refine((value) => value === null || value.length >= 4, {
    message: 'A session password must be at least 4 characters',
  })
  .refine((value) => value === null || value.length <= 72, {
    message: 'A session password can be at most 72 characters',
  })
  .nullable()
  .optional();

export const sessionNameSchema = z
  .string()
  .trim()
  .min(3, 'Give the session a name')
  .max(120, 'That name is too long');

export const customScaleValuesSchema = z
  .array(z.string().trim().min(1).max(CUSTOM_SCALE_LIMITS.maxValueLength))
  .transform(normalizeCustomValues)
  .refine((values) => values.length >= CUSTOM_SCALE_LIMITS.minValues, {
    message: `A custom deck needs at least ${CUSTOM_SCALE_LIMITS.minValues} cards`,
  })
  .refine((values) => values.length <= CUSTOM_SCALE_LIMITS.maxValues, {
    message: `A custom deck can hold at most ${CUSTOM_SCALE_LIMITS.maxValues} cards`,
  });

const baseSessionFields = {
  name: sessionNameSchema,
  description: z.string().trim().max(2000).optional().nullable(),
  teamId: z.cuid().optional().nullable(),
  scaleType: z.enum(EstimationScaleType).default(EstimationScaleType.FIBONACCI),
  customScaleValues: customScaleValuesSchema.optional(),
  /** Sent in plain text over HTTPS and hashed before storage. */
  password: optionalSessionPassword,
  autoReveal: z.boolean().default(true),
  allowObservers: z.boolean().default(true),
  anonymousVoting: z.boolean().default(false),
  allowGuests: z.boolean().default(true),
  /** Off by default: writing into someone's backlog is opt-in. */
  pushEstimates: z.boolean().default(false),
  view: z.enum(SessionView).default(SessionView.STANDARD),
  timerMode: z.enum(TimerMode).default(TimerMode.COUNT_UP),
  perStorySeconds: z.number().int().min(15).max(3600).optional().nullable(),
};

/**
 * A custom scale is meaningless without values, and picking a preset while
 * also sending values is ambiguous - reject both rather than guessing.
 */
function assertScaleIsCoherent(
  data: { scaleType: EstimationScaleType; customScaleValues?: string[] | undefined },
  ctx: z.RefinementCtx,
): void {
  if (data.scaleType === EstimationScaleType.CUSTOM && !data.customScaleValues) {
    ctx.addIssue({
      code: 'custom',
      path: ['customScaleValues'],
      message: 'Add the card values for your custom deck',
    });
  }
}

export const createSessionSchema = z
  .object(baseSessionFields)
  .superRefine(assertScaleIsCoherent);

export type CreateSessionInput = z.infer<typeof createSessionSchema>;

export const updateSessionSchema = z
  .object({
    name: sessionNameSchema.optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    scaleType: z.enum(EstimationScaleType).optional(),
    customScaleValues: customScaleValuesSchema.optional(),
    autoReveal: z.boolean().optional(),
    allowObservers: z.boolean().optional(),
    anonymousVoting: z.boolean().optional(),
    allowGuests: z.boolean().optional(),
    pushEstimates: z.boolean().optional(),
    view: z.enum(SessionView).optional(),
    timerMode: z.enum(TimerMode).optional(),
    perStorySeconds: z.number().int().min(15).max(3600).nullable().optional(),
    /** null clears the password, undefined leaves it untouched. */
    password: optionalSessionPassword,
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Nothing to update',
  });

export type UpdateSessionInput = z.infer<typeof updateSessionSchema>;

export const joinSessionSchema = z.object({
  /** Observers only; voters and moderators are resolved from team membership. */
  role: z.enum([ParticipantRole.VOTER, ParticipantRole.OBSERVER]).optional(),
  password: z.string().optional(),
});

export type JoinSessionInput = z.infer<typeof joinSessionSchema>;

export const voteSchema = z.object({
  /** The card face. Validated against the session deck server-side. */
  value: z.string().min(1).max(16),
});

export const finalizeSchema = z.object({
  estimate: z.string().min(1).max(16),
});

export const timerActionSchema = z.object({
  action: z.enum(['start', 'pause', 'reset']),
});

export const listSessionsQuerySchema = z.object({
  status: z.enum(SessionStatus).optional(),
  teamId: z.cuid().optional(),
  search: z.string().trim().max(120).optional(),
  /**
   * `mine` lists what the caller created or took part in. `all` lifts that
   * filter for the admin housekeeping screen; it is refused for everyone else
   * rather than quietly downgraded, so a hand-edited query string never
   * returns a shorter list than it asked for without saying so.
   */
  scope: z.enum(['mine', 'all']).default('mine'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListSessionsQuery = z.infer<typeof listSessionsQuerySchema>;

export const sessionIdParamsSchema = z.object({ id: z.cuid() });
