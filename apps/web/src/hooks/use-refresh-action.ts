'use client'

import { useCallback, useState } from 'react'
import type { RefreshResult } from './use-refresh-confirmation'

/**
 * Tracks a refresh the caller starts and completes, for example through a child's completion callback. Completing
 * with an outcome bumps the result version, so `PlatformPageRefreshButton` confirms a successful refresh.
 */
export const useRefreshResult = () => {
  const [refreshing, setRefreshing] = useState(false)
  const [refreshResult, setRefreshResult] = useState<RefreshResult & { version: number }>({
    version: 0,
    succeeded: false
  })
  const start = useCallback(() => setRefreshing(true), [])
  /** Without an outcome the refresh only stops, leaving the last result in place. */
  const complete = useCallback((succeeded?: boolean) => {
    setRefreshing(false)
    if (succeeded !== undefined) setRefreshResult(previous => ({ version: previous.version + 1, succeeded }))
  }, [])
  return { refreshing, refreshResult, start, complete }
}

/** Runs `fn` as a refresh. `fn` may return `false` to report a failed refresh; a throw leaves the result unchanged. */
export const useRefreshAction = (fn: () => Promise<boolean | void>) => {
  const { refreshing, refreshResult, start, complete } = useRefreshResult()
  const refresh = async () => {
    start()
    let succeeded: boolean | undefined
    try {
      succeeded = (await fn()) !== false
    } finally {
      complete(succeeded)
    }
  }
  return { refreshing, refresh, refreshResult }
}
