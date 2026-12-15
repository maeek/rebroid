'use client'

import { useTranslations } from 'next-intl'
import { useRouterRefresh } from '@/hooks/use-router-refresh'
import { StateView, type StateViewAction } from '@/shared/ui/state-view'
import type { StateArtwork } from '@/shared/ui/state-illustration'

export const PageLoadFailure = ({
  title,
  description,
  requestId,
  backAction,
  retry = true,
  scope = 'page',
  headingLevel = 2,
  artwork,
  className
}: {
  title: string
  description: string
  requestId?: string
  backAction?: StateViewAction
  retry?: boolean
  scope?: 'page' | 'immersive'
  headingLevel?: 1 | 2
  artwork?: StateArtwork
  className?: string
}) => {
  const t = useTranslations('sharedUi.pageLoadFailure')
  const { isRefreshing: pending, refresh } = useRouterRefresh()
  return (
    <StateView
      scope={scope}
      className={className}
      headingLevel={headingLevel}
      artwork={artwork}
      kind={retry ? 'unavailable' : 'not-found'}
      title={title}
      description={description}
      requestId={requestId}
      actions={[
        ...(retry
          ? [
              {
                label: t('retry'),
                retry: true,
                pending,
                pendingLabel: t('retrying'),
                onClick: refresh
              }
            ]
          : []),
        ...(backAction ? [backAction] : [])
      ]}
    />
  )
}
