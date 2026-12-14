import { z } from 'zod'

export const recommendationInput = z.object({ requirements: z.string().trim().min(12).max(2000) })
export const recommendationOutput = z.object({
  matches: z.array(z.object({
    id: z.string(),
    score: z.number().min(0).max(100),
    explanation: z.string().min(1).max(280),
  })).max(10),
})
