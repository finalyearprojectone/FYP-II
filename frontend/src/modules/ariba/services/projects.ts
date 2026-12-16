import { apiRequest } from '@/lib/api'
import type { ProjectQuery, ProjectSummary } from '@/modules/ariba/types'

export type ProjectCategory = { id: string; name: string; slug: string }

export function listProjects(query: ProjectQuery = {}) {
  const params = new URLSearchParams()
  const { mine, ...values } = query
  for (const [key, value] of Object.entries(values)) if (value) params.set(key, String(value))
  return apiRequest<{
    data: ProjectSummary[]
    pagination: { pages: number; total: number }
    counts?: Record<string, number>
  }>('/projects' + (mine ? '/mine' : '') + '?' + params)
}

export function listProjectCategories() {
  return apiRequest<{ data: ProjectCategory[] }>('/categories/projects')
}

export function uploadListing(id: string | undefined, body: FormData, progress: (n: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest()
    request.open(id ? 'PATCH' : 'POST', '/api/proxy/projects' + (id ? '/' + encodeURIComponent(id) : ''))
    request.responseType = 'json'
    request.upload.onprogress = (e) => {
      if (e.lengthComputable) progress(Math.round((e.loaded / e.total) * 100))
    }
    request.onerror = () => reject(Error('Connection lost. Check My Projects before retrying.'))
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) return resolve()
      const error = request.response?.error,
        detail = error?.details?.[0]
      reject(
        Error(
          detail ? detail.path + ' — ' + detail.message : error?.message || 'Could not save the project.',
        ),
      )
    }
    request.send(body)
  })
}
