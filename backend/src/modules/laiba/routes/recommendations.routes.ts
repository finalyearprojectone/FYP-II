import { Router, type NextFunction, type Request, type Response } from 'express'
import { recommendationInput } from '../validators/recommendations.validator.js'
import { requireAuth } from '../../../middleware/auth.js'
import { asyncHandler } from '../../../shared/async-handler.js'
import { technologyOptions } from '../../ariba/services/catalog.js'
import {
  analyzeRequirements,
  collectEvidence,
  rankProjectsByKeywords,
  type RecommendationProject,
} from '../services/recommendations.service.js'
import { eligibleTechnologies, findRecommendationCandidates } from '../services/recommendation-candidates.service.js'
import {
  AiRecommendationError,
  rankWithAi,
  type AiFailureReason,
  type AiGenerator,
} from '../services/recommendation-ai.service.js'
import { recommendationLimiter } from '../services/recommendation-rate-limit.js'

const failure = (statusCode: number, message: string) => Object.assign(new Error(message), { statusCode })

// Counted per signed-in user, before any database or AI work.
function rateLimit(req: Request, res: Response, next: NextFunction) {
  const result = recommendationLimiter.take(req.user!.id)
  if (result.allowed) return next()
  res.setHeader('Retry-After', String(result.retryAfterSeconds))
  next(failure(429, `Too many recommendation requests. Try again in ${result.retryAfterSeconds} seconds.`))
}

const FALLBACK_NOTES: Record<AiFailureReason, string> = {
  'not-configured': 'AI ranking is not configured on this server, so these results use keyword matching.',
  timeout: 'AI ranking took too long, so these results use keyword matching instead.',
  authentication: 'AI ranking is unavailable right now, so these results use keyword matching.',
  'rate-limited': 'The AI service is busy right now, so these results use keyword matching.',
  'invalid-response': 'The AI service returned an unusable answer, so these results use keyword matching.',
  'provider-error': 'AI ranking is unavailable right now, so these results use keyword matching.',
}

// Card fields only. The description is used for ranking but is not sent to the client.
function publicProject({ description: _description, ...visible }: RecommendationProject) {
  return visible
}

type AiOptions = { generate?: AiGenerator; configured?: boolean; timeoutMs?: number }

// The options let tests supply a fake AI generator; production uses the Groq defaults.
export function createRecommendationRoutes(ai: AiOptions = {}) {
  const routes = Router()
  routes.post(
    '/',
    requireAuth,
    rateLimit,
    asyncHandler(async (req, res) => {
      const { requirements } = recommendationInput.parse(req.body)
      const criteria = analyzeRequirements(requirements, technologyOptions(await eligibleTechnologies()))
      if (!criteria.keywords.length && !criteria.technologies.length)
        throw failure(400, 'Describe at least one feature, technology or topic you need.')

      // Eligibility and budget filters run in this query, before any ranking.
      const candidates = await findRecommendationCandidates(criteria)
      if (!candidates.length)
        return res.json({
          data: [],
          method: 'none',
          criteria,
          note:
            criteria.budgetMax === null
              ? 'There are no approved projects available yet.'
              : 'No approved projects are listed within your budget.',
        })

      try {
        const ranking = await rankWithAi(requirements, criteria, candidates, ai)
        return res.json({
          data: ranking.matches.map((match) => ({
            project: publicProject(match.project),
            score: match.score,
            scoreType: 'ai-relevance',
            explanation: match.explanation,
            matchedNeeds: match.matchedNeeds,
            // Facts computed from the listing itself, shown next to the AI explanation.
            evidence: collectEvidence(match.project, criteria),
          })),
          method: 'ai',
          criteria,
          understanding: ranking.understanding,
          note: 'Ranked by AI for relevance to your requirements.',
        })
      } catch (error) {
        if (!(error instanceof AiRecommendationError)) throw error
        const ranked = rankProjectsByKeywords(criteria, candidates)
        return res.json({
          data: ranked.map((match) => ({
            project: publicProject(match.project),
            score: match.score,
            scoreType: 'keyword-match',
            explanation: match.explanation,
            matchedNeeds: [],
            evidence: match.evidence,
          })),
          method: 'keyword-fallback',
          fallbackReason: error.reason,
          criteria,
          note: FALLBACK_NOTES[error.reason],
        })
      }
    }),
  )
  return routes
}

export const recommendationRoutes = createRecommendationRoutes()
