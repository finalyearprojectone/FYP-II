// In-memory sliding-window limiter keyed by user id. Each recommendation request can trigger a paid AI call.
// State is per API process and resets on restart, like the existing authentication limits.
type Window = { limit: number; windowMs: number }

export function createRateLimiter(windows: Window[], now: () => number = Date.now) {
  const hits = new Map<string, number[]>()
  const longest = Math.max(...windows.map((w) => w.windowMs))

  function sweep(time: number) {
    for (const [key, list] of hits) if (!list.length || time - list[list.length - 1] >= longest) hits.delete(key)
  }

  return {
    /** Records a request when allowed; otherwise reports how long to wait. Rejected requests are not counted. */
    take(key: string): { allowed: true } | { allowed: false; retryAfterSeconds: number } {
      const time = now()
      if (hits.size > 10_000) sweep(time)
      const list = (hits.get(key) ?? []).filter((t) => time - t < longest)
      for (const { limit, windowMs } of windows) {
        const recent = list.filter((t) => time - t < windowMs)
        if (recent.length >= limit)
          return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((recent[0] + windowMs - time) / 1000)) }
      }
      list.push(time)
      hits.set(key, list)
      return { allowed: true }
    },
    reset() {
      hits.clear()
    },
  }
}

// Each assistant message can trigger several model calls (tool steps plus an AI-ranked search), so it has its own budget.
export const assistantLimiter = createRateLimiter([
  { limit: 8, windowMs: 60_000 },
  { limit: 80, windowMs: 3_600_000 },
])

export const recommendationLimiter = createRateLimiter([
  { limit: 6, windowMs: 60_000 },
  { limit: 40, windowMs: 3_600_000 },
])

// Voice input: each request is one transcription call of up to a minute of audio.
export const transcriptionLimiter = createRateLimiter([
  { limit: 6, windowMs: 60_000 },
  { limit: 60, windowMs: 3_600_000 },
])
