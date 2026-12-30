'use client'

import { useCallback, useState } from 'react'
import { useConfirmedFeedback } from './use-confirmed-feedback'

/**
 * `version` must change identity when a refresh delivers an answer, and only then; `succeeded` rejects error fallbacks.
 * The data of a query is no version: it stays the same object when the answer is equal.
 */
export type RefreshResult = { version: unknown; succeeded: boolean }

/** Confirms a refresh the user requested once it finishes with a fresh, successful result. */
export const useRefreshConfirmation = (isRefreshing: boolean, refreshResult?: RefreshResult) => {
  const { confirmation, confirm, reset } = useConfirmedFeedback<boolean>()
  const [attempt, setAttempt] = useState<{ version: unknown } | null>(null)
  const version = refreshResult?.version
  const succeeded = refreshResult?.succeeded
  if (attempt && !isRefreshing) {
    // A finished refresh can still contain stale data or an error fallback.
    if (version !== attempt.version && succeeded) confirm(true)
    setAttempt(null)
  }
  const begin = useCallback(() => {
    reset()
    setAttempt({ version })
  }, [reset, version])
  return { confirmed: Boolean(confirmation) && !isRefreshing, begin }
}
