import { z } from 'zod';

import {
  GUEST_NAME_RULES,
  PASSWORD_RULES,
  SESSION_CODE_PATTERN,
} from '../auth/constants';

/**
 * Validation schemas shared by the API routes and the forms that post to
 * them, so client-side feedback and server-side enforcement can never drift.
 */

export const emailSchema = z
  .email('Enter a valid email address')
  .max(255)
  .transform((value) => value.toLowerCase().trim());

export const passwordSchema = z
  .string()
  .min(PASSWORD_RULES.minLength, `Use at least ${PASSWORD_RULES.minLength} characters`)
  .max(PASSWORD_RULES.maxLength, 'That password is too long');

export const displayNameSchema = z
  .string()
  .trim()
  .min(2, 'Enter your name')
  .max(60, 'That name is too long');

export const registerSchema = z.object({
  name: displayNameSchema,
  email: emailSchema,
  password: passwordSchema,
});

export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Enter your password'),
});

export type LoginInput = z.infer<typeof loginSchema>;

export const sessionCodeSchema = z
  .string()
  .trim()
  .transform((value) => value.toUpperCase().replace(/\s/g, ''))
  .refine((value) => SESSION_CODE_PATTERN.test(value), {
    message: 'Session codes look like ABC-234',
  });

export const guestJoinSchema = z.object({
  code: sessionCodeSchema,
  displayName: z
    .string()
    .trim()
    .min(GUEST_NAME_RULES.minLength, 'Enter a name so the team knows who you are')
    .max(GUEST_NAME_RULES.maxLength, 'That name is too long'),
  password: z.string().optional(),
});

export type GuestJoinInput = z.infer<typeof guestJoinSchema>;

export const updateProfileSchema = z.object({
  name: displayNameSchema.optional(),
  image: z.url().max(500).nullish(),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Enter your current password'),
  newPassword: passwordSchema,
});
