'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'

/** Re-renders the current route's server components and reports when the refreshed page has rendered. */
export const useRouterRefresh = () => {
  const router = useRouter()
  const [isRefreshing, startRefresh] = useTransition()
  return { isRefreshing, refresh: () => startRefresh(() => router.refresh()) }
}

/** Router refresh state shaped for `PlatformPageRefreshButton`, confirming once `version` changes. */
export const useInventoryRefresh = (version: unknown) => {
  const { isRefreshing, refresh } = useRouterRefresh()
  return {
    isRefreshing,
    onRefresh: refresh,
    refreshResult: { version, succeeded: true }
  }
}
