import { z } from 'zod'

export const challengeInput = z.object({
  title: z.string().trim().min(12).max(140),
  body: z.string().trim().min(80).max(12000),
  categoryId: z.string().min(1),
})

export const commentInput = z.object({
  body: z.string().trim().min(2).max(3000),
  parentId: z.string().optional(),
})
