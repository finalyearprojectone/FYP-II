import { z } from 'zod'
export const displayName = z.string().trim().min(2).max(80).regex(/^[^\x00-\x1f\x7f]+$/, 'Use a single line for your name.')
export const emailInput = z
  .object({ email: z.string().trim().toLowerCase().email('Enter a valid email address.').max(254) })
  .strict()
const password = z
  .string()
  .max(1024)
  .regex(/[A-Z]/, 'Add an uppercase letter.')
  .regex(/[a-z]/, 'Add a lowercase letter.')
  .regex(/[0-9]/, 'Add a number.')
  .regex(/[^\p{L}\p{N}\s]/u, 'Add a special character.')
  .refine((s) => Array.from(s).length >= 8, 'Use at least 8 characters.')
const pair = { password, confirmPassword: z.string().max(1024) }
const matches = (v: { password: string; confirmPassword: string }) => v.password === v.confirmPassword
export const resetInput = z.object(pair).strict().refine(matches, 'Passwords do not match.')
export const registerInput = emailInput
  .extend({
    ...pair,
    name: displayName,
    role: z.enum(['STUDENT', 'BUYER', 'COMMUNITY_MEMBER']),
  })
  .refine(matches, 'Passwords do not match.')
export const loginInput = emailInput.extend({ password: z.string().min(1).max(1024) })
export const flowInput = z
  .object({ flowId: z.string().uuid(), purpose: z.enum(['SIGNUP', 'RECOVERY']) })
  .strict()
export const codeInput = flowInput.extend({ code: z.string().regex(/^\d{6}$/) })
