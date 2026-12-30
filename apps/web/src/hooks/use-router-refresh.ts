'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'

/** Re-renders the current route's server components and reports when the refreshed page has rendered. */
export const useRouterRefresh = () => {
  const router = useRouter()
  const [isRefreshing, startRefresh] = useTransition()
  return { isRefreshing, refresh: () => startRefresh(() => router.refresh()) }
}

/**
 * Router refresh state shaped for `PlatformPageRefreshButton`, confirming once `version` changes. `version` is what the
 * page read, or undefined when the read failed. A page that streams its reads says with `reading` that one of them has
 * not answered: the router is done when the page starts, before they are.
 */
export const useInventoryRefresh = (version: unknown, reading = false) => {
  const { isRefreshing, refresh } = useRouterRefresh()
  return {
    isRefreshing: isRefreshing || reading,
    onRefresh: refresh,
    refreshResult: { version, succeeded: version !== undefined }
  }
}
