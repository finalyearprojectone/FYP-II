import { Router, type NextFunction, type Request, type Response } from 'express'
import { recommendationInput } from '../validators/recommendations.validator.js'
import { requireAuth } from '../../../middleware/auth.js'
import { asyncHandler } from '../../../shared/async-handler.js'
import { failure, recommendProjects, type AiOptions } from '../services/recommendation-pipeline.service.js'
import { recommendationLimiter } from '../services/recommendation-rate-limit.js'
import { createAssistantRoutes, type AssistantOptions } from './assistant.routes.js'

// Counted per signed-in user, before any database or AI work.
function rateLimit(req: Request, res: Response, next: NextFunction) {
  const result = recommendationLimiter.take(req.user!.id)
  if (result.allowed) return next()
  res.setHeader('Retry-After', String(result.retryAfterSeconds))
  next(failure(429, `Too many recommendation requests. Try again in ${result.retryAfterSeconds} seconds.`))
}

// The options let tests supply a fake AI generator; production uses the Groq defaults.
export function createRecommendationRoutes(ai: AiOptions = {}, assistant: AssistantOptions = { recommendation: ai }) {
  const routes = Router()
  // The AI Assistant lives under Laiba's /api/recommendations namespace: /api/recommendations/assistant/*.
  routes.use('/assistant', createAssistantRoutes(assistant))
  routes.post(
    '/',
    requireAuth,
    rateLimit,
    asyncHandler(async (req, res) => {
      const { requirements } = recommendationInput.parse(req.body)
      // The pipeline enforces eligibility and budget filters before ranking and falls back to keyword matching.
      return res.json(await recommendProjects(requirements, ai))
    }),
  )
  return routes
}

export const recommendationRoutes = createRecommendationRoutes()
