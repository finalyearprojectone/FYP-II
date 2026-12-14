const apiOrigin = '/api/proxy'

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${apiOrigin}${path}`, {
    ...init,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...init.headers },
  })
  const payload = await response.json().catch(() => null)
  if (!response.ok) {
    const message = payload?.error?.details?.[0]?.message ?? payload?.error?.message ?? 'The service could not complete this request.'
    throw new Error(message)
  }
  return payload as T
}
