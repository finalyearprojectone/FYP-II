import { z } from 'zod'

const target = z.string().trim().min(1).max(128).optional()
export const reportInput = z
  .object({
    projectId: target,
    challengeId: target,
    commentId: target,
    reason: z.string().trim().min(5).max(200),
    details: z.string().trim().max(2000).optional(),
  })
  .strict()
  .refine(
    (input) => [input.projectId, input.challengeId, input.commentId].filter(Boolean).length === 1,
    'Select exactly one target.',
  )
