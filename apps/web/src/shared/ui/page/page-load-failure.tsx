'use client'

import { useRouterRefresh } from '@/hooks/use-router-refresh'
import { StateView, type StateViewAction } from '@/shared/ui/state-view'

export const PageLoadFailure = ({
  title,
  description,
  requestId,
  backAction,
  retry = true
}: {
  title: string
  description: string
  requestId?: string
  backAction?: StateViewAction
  retry?: boolean
}) => {
  const { isRefreshing: pending, refresh } = useRouterRefresh()
  return (
    <StateView
      scope='page'
      headingLevel={2}
      kind={retry ? 'unavailable' : 'not-found'}
      title={title}
      description={description}
      requestId={requestId}
      actions={[
        ...(retry
          ? [
              {
                label: 'Try again',
                pending,
                pendingLabel: 'Retrying…',
                onClick: refresh
              }
            ]
          : []),
        ...(backAction ? [backAction] : [])
      ]}
    />
  )
}
