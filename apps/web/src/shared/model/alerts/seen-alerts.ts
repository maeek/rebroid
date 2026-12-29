import type { Alert } from '@/shared/contracts/alerts'

/** Beside the notification inbox, which a tab keeps for itself too. */
const storageKey = 'rebroid-seen-alerts'

const readSeen = (): ReadonlySet<string> | null => {
  try {
    const stored: unknown = JSON.parse(window.sessionStorage.getItem(storageKey) ?? 'null')
    return Array.isArray(stored) ? new Set(stored.filter(id => typeof id === 'string')) : null
  } catch {
    return null
  }
}

/**
 * The open alerts that this tab has not told of yet, the oldest first, after which they count as told. An alert that
 * ended is forgotten: one that comes back has another id.
 */
export const takeUnseenAlerts = (open: readonly Alert[]): Alert[] => {
  const seen = readSeen()
  const unseen = open.filter(({ id }) => !seen?.has(id)).toReversed()
  if (unseen.length > 0 || seen?.size !== open.length) {
    try {
      window.sessionStorage.setItem(storageKey, JSON.stringify(open.map(({ id }) => id)))
    } catch {
      // Storage can be full or disabled. The caller then tells of them once for each page load.
    }
  }
  return unseen
}
