'use client'

import type { ComponentProps } from 'react'
import { useRouterRefresh } from '@/hooks/use-router-refresh'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'

export function WorkflowListRefresh({
  label,
  version,
  disabled,
  variant,
  className
}: {
  label: string
  version: unknown
  disabled?: boolean
  variant?: ComponentProps<typeof PlatformPageRefreshButton>['variant']
  className?: string
}) {
  const { isRefreshing, refresh } = useRouterRefresh()
  return (
    <PlatformPageRefreshButton
      label={label}
      variant={variant}
      className={className}
      disabled={disabled}
      isRefreshing={isRefreshing}
      refreshResult={{ version, succeeded: true }}
      onRefresh={refresh}
    />
  )
}
