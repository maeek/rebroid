'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'

export function WorkflowListRefresh({
  label,
  version,
  disabled
}: {
  label: string
  version: unknown
  disabled?: boolean
}) {
  const router = useRouter()
  const [refreshing, startRefresh] = useTransition()
  return (
    <PlatformPageRefreshButton
      label={label}
      disabled={disabled}
      isRefreshing={refreshing}
      refreshResult={{ version, succeeded: true }}
      onRefresh={() => startRefresh(() => router.refresh())}
    />
  )
}
