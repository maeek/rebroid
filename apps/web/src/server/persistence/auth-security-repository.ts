import 'server-only'
import { getDatabase } from './database'

export const consumePersistentRateLimit = (keyHash: string, limit: number, windowMs: number) => {
  const client = getDatabase()
  const now = Date.now()
  return client.transaction(() => {
    client.prepare('DELETE FROM login_rate_limits WHERE reset_at <= ?').run(now)
    const current = client
      .prepare('SELECT attempt_count, reset_at FROM login_rate_limits WHERE key_hash = ?')
      .get(keyHash) as { attempt_count: number; reset_at: number } | undefined

    if (!current) {
      client
        .prepare('INSERT INTO login_rate_limits (key_hash, attempt_count, reset_at) VALUES (?, 1, ?)')
        .run(keyHash, now + windowMs)
      return true
    }
    if (current.attempt_count >= limit) return false
    client.prepare('UPDATE login_rate_limits SET attempt_count = attempt_count + 1 WHERE key_hash = ?').run(keyHash)
    return true
  })()
}

export const clearPersistentRateLimits = (keyHashes: string[]) => {
  const remove = getDatabase().prepare('DELETE FROM login_rate_limits WHERE key_hash = ?')
  getDatabase().transaction(() => keyHashes.forEach(keyHash => remove.run(keyHash)))()
}
