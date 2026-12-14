import { apiRequest } from '@/lib/api'
import type { ChallengeSummary } from '@/modules/rabia/types'

export type ChallengeCategory = { id: string; name: string; slug: string }

export function listChallenges(query: { q?: string; category?: string; page?: number; limit?: number } = {}) {
  const params = new URLSearchParams()
  if (query.page) params.set('page', String(query.page))
  if (query.limit) params.set('limit', String(query.limit))
  if (query.q) params.set('q', query.q)
  if (query.category) params.set('category', query.category)
  return apiRequest<{ data: ChallengeSummary[] }>(`/challenges?${params.toString()}`)
}

export function listChallengeCategories() {
  return apiRequest<{ data: ChallengeCategory[] }>('/categories/challenges')
}
