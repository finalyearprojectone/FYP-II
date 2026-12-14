import { apiRequest } from '@/lib/api'
import type { ProjectQuery, ProjectSummary } from '@/modules/ariba/types'

export type ProjectCategory = { id: string; name: string; slug: string }

export function listProjects(query: ProjectQuery = {}) {
  const params = new URLSearchParams()
  if (query.q) params.set('q', query.q)
  if (query.category) params.set('category', query.category)
  if (query.page) params.set('page', String(query.page))
  if (query.limit) params.set('limit', String(query.limit))
  return apiRequest<{ data: ProjectSummary[]; pagination: { pages: number } }>(
    `/projects?${params.toString()}`,
  )
}

export function listProjectCategories() {
  return apiRequest<{ data: ProjectCategory[] }>('/categories/projects')
}
