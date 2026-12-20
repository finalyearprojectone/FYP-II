import { z } from 'zod'

export const recommendationInput = z.object({ requirements: z.string().trim().min(12).max(2000) })

// Structured output the AI model must return. The server validates it again before use.
export const aiRecommendationOutput = z.object({
  intent: z.string().min(1).max(300),
  keyNeeds: z.array(z.string().min(1).max(80)).max(10),
  matches: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        score: z.number().min(0).max(100),
        matchedNeeds: z.array(z.string().max(80)).max(10),
        explanation: z.string().min(1).max(320),
      }),
    )
    .max(10),
})
export type AiRecommendationOutput = z.infer<typeof aiRecommendationOutput>
