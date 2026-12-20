import { apiRequest } from '@/lib/api'
import type { Recommendation, RecommendationCriteria } from '@/modules/laiba/types'

export type RecommendationResponse = {
  data: Recommendation[]
  note: string
  // none: no eligible projects to rank, so neither AI nor keyword matching ran.
  method: 'ai' | 'keyword-fallback' | 'none'
  fallbackReason?: string
  criteria: RecommendationCriteria
  understanding?: { intent: string; keyNeeds: string[] }
}

export function requestRecommendations(requirements: string) {
  return apiRequest<RecommendationResponse>('/recommendations', { method: 'POST', body: JSON.stringify({ requirements }) })
}
