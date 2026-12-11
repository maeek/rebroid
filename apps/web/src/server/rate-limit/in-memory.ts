type RateLimitEntry = {
  count: number
  resetAt: number
}

type RateLimitState = {
  entries: Map<string, RateLimitEntry>
  nextExpiry: number
}

// Route handlers and Server Actions can load separate copies of this module, so the counters live on globalThis.
const runtime = globalThis as typeof globalThis & { rebroidRateLimits?: RateLimitState }
const state: RateLimitState = (runtime.rebroidRateLimits ??= { entries: new Map(), nextExpiry: Infinity })
const maxTrackedKeys = 10_000

const removeExpiredEntries = (now: number) => {
  state.nextExpiry = Infinity
  for (const [key, entry] of state.entries) {
    if (entry.resetAt <= now) {
      state.entries.delete(key)
    } else {
      state.nextExpiry = Math.min(state.nextExpiry, entry.resetAt)
    }
  }
}

export const consumeRateLimit = (key: string, limit: number, windowMs: number) => {
  const { entries } = state
  const now = Date.now()
  const current = entries.get(key)
  if (!current && entries.size >= maxTrackedKeys) {
    if (now < state.nextExpiry) return false
    removeExpiredEntries(now)
    if (entries.size >= maxTrackedKeys) return false
  }

  if (!current || current.resetAt <= now) {
    const resetAt = now + windowMs
    entries.set(key, { count: 1, resetAt })
    state.nextExpiry = Math.min(state.nextExpiry, resetAt)
    return true
  }

  if (current.count >= limit) {
    return false
  }

  current.count += 1
  return true
}
