import { apiRequest } from '@/lib/api'
import type { Recommendation } from '@/modules/laiba/types'

export type RecommendationResponse = { data: Recommendation[]; note: string; method: 'ai-gateway' | 'keyword-fallback' }

export function requestRecommendations(requirements: string) {
  return apiRequest<RecommendationResponse>('/recommendations', { method: 'POST', body: JSON.stringify({ requirements }) })
}
