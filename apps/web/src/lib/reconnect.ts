/** The pause before a retry: it doubles from `firstMs` with every failure before it, up to `maxMs`. */
export const backoffMs = (failures: number, firstMs: number, maxMs: number) => Math.min(firstMs * 2 ** failures, maxMs)

const canConnect = () => document.visibilityState !== 'hidden' && navigator.onLine

/**
 * Calls `reconnect` once: after `delayMs`, or at once when the network returns or the tab becomes visible. A hidden
 * or offline tab waits. Returns what cancels it.
 */
export const scheduleReconnect = (delayMs: number, reconnect: () => void) => {
  const cancel = () => {
    clearTimeout(timer)
    window.removeEventListener('online', attempt)
    document.removeEventListener('visibilitychange', attempt)
  }
  const attempt = () => {
    if (!canConnect()) return
    cancel()
    reconnect()
  }
  const timer = setTimeout(attempt, delayMs)
  window.addEventListener('online', attempt)
  document.addEventListener('visibilitychange', attempt)
  return cancel
}
