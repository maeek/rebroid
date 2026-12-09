'use client'

import { useCallback, useEffect, useState } from 'react'
import { useConfirmedFeedback } from './use-confirmed-feedback'

/** `version` must change identity only when a refresh delivers new data; `succeeded` rejects error fallbacks. */
export type RefreshResult = { version: unknown; succeeded: boolean }

/** Confirms a refresh the user requested once it finishes with a fresh, successful result. */
export const useRefreshConfirmation = (isRefreshing: boolean, refreshResult?: RefreshResult) => {
  const { confirmation, confirm, reset } = useConfirmedFeedback<boolean>()
  const [attempt, setAttempt] = useState<{ version: unknown } | null>(null)
  const version = refreshResult?.version
  const succeeded = refreshResult?.succeeded
  useEffect(() => {
    if (!attempt || isRefreshing) return
    // A finished refresh can still contain stale data or an error fallback.
    if (version !== attempt.version && succeeded) confirm(true)
    setAttempt(null)
  }, [attempt, isRefreshing, version, succeeded, confirm])
  const begin = useCallback(() => {
    reset()
    setAttempt({ version })
  }, [reset, version])
  return { confirmed: Boolean(confirmation) && !isRefreshing, begin }
}
