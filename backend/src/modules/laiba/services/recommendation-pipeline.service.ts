// The complete recommendation pipeline, shared by POST /api/recommendations and the assistant's searchProjects tool.
// Extracted from recommendations.routes.ts without behaviour changes: same filters, ranking, grounding and fallback.
import { technologyOptions } from '../../ariba/services/catalog.js'
import {
  analyzeRequirements,
  collectEvidence,
  rankProjectsByKeywords,
  type Criteria,
  type Evidence,
  type RecommendationProject,
} from './recommendations.service.js'
import { eligibleTechnologies, findRecommendationCandidates } from './recommendation-candidates.service.js'
import { AiRecommendationError, rankWithAi, type AiFailureReason, type AiGenerator } from './recommendation-ai.service.js'

export const failure = (statusCode: number, message: string) => Object.assign(new Error(message), { statusCode })

export const NEEDS_DETAIL_MESSAGE = 'Describe at least one feature, technology or topic you need.'

const FALLBACK_NOTES: Record<AiFailureReason, string> = {
  'not-configured': 'AI ranking is not configured on this server, so these results use keyword matching.',
  timeout: 'AI ranking took too long, so these results use keyword matching instead.',
  authentication: 'AI ranking is unavailable right now, so these results use keyword matching.',
  'rate-limited': 'The AI service is busy right now, so these results use keyword matching.',
  'invalid-response': 'The AI service returned an unusable answer, so these results use keyword matching.',
  'provider-error': 'AI ranking is unavailable right now, so these results use keyword matching.',
}

export type PublicRecommendationProject = Omit<RecommendationProject, 'description'>

// Card fields only. The description is used for ranking but is not sent to the client.
export function publicProject({ description: _description, ...visible }: RecommendationProject): PublicRecommendationProject {
  return visible
}

export type RecommendationItem = {
  project: PublicRecommendationProject
  score: number
  scoreType: 'ai-relevance' | 'keyword-match'
  explanation: string
  matchedNeeds: string[]
  evidence: Evidence
}

export type RecommendationResult = {
  data: RecommendationItem[]
  method: 'ai' | 'keyword-fallback' | 'none'
  criteria: Criteria
  understanding?: { intent: string; keyNeeds: string[] }
  fallbackReason?: AiFailureReason
  note: string
}

export type AiOptions = { generate?: AiGenerator; configured?: boolean; timeoutMs?: number }

/**
 * Throws a 400 error (statusCode 400) when the requirements contain no keyword or technology.
 * The returned object is exactly the public JSON body of POST /api/recommendations.
 */
export async function recommendProjects(requirements: string, ai: AiOptions = {}): Promise<RecommendationResult> {
  const criteria = analyzeRequirements(requirements, technologyOptions(await eligibleTechnologies()))
  if (!criteria.keywords.length && !criteria.technologies.length) throw failure(400, NEEDS_DETAIL_MESSAGE)

  // Eligibility and budget filters run in this query, before any ranking.
  const candidates = await findRecommendationCandidates(criteria)
  if (!candidates.length)
    return {
      data: [],
      method: 'none',
      criteria,
      note:
        criteria.budgetMax === null
          ? 'There are no approved projects available yet.'
          : 'No approved projects are listed within your budget.',
    }

  try {
    const ranking = await rankWithAi(requirements, criteria, candidates, ai)
    return {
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
    }
  } catch (error) {
    if (!(error instanceof AiRecommendationError)) throw error
    const ranked = rankProjectsByKeywords(criteria, candidates)
    return {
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
    }
  }
}
