'use client'

import { useTranslations } from 'next-intl'
import { useRouterRefresh } from '@/hooks/use-router-refresh'
import { StateView, type StateViewAction } from '@/shared/ui/state-view'
import { useHomeAction } from './use-home-action'
import type { PageReadFailure } from '@/shared/model/streamed'
import type { StateArtwork } from '@/shared/ui/state-illustration'

/** The page could not be read. It says why where the read knows it, so that a page only names what is missing. */
export const PageLoadFailure = ({
  title,
  description,
  failure,
  requestId = failure?.requestId,
  backAction,
  retry = true,
  scope = 'page',
  headingLevel = 2,
  artwork,
  className
}: {
  title: string
  /** What the page needs, instead of the usual text. A known reason, such as a silent container engine, comes first. */
  description?: string
  /** What the read answered. */
  failure?: PageReadFailure
  requestId?: string
  /** `home` leads to the first page the account may open. */
  backAction?: StateViewAction | 'home'
  retry?: boolean
  scope?: 'page' | 'immersive'
  headingLevel?: 1 | 2
  artwork?: StateArtwork
  className?: string
}) => {
  const t = useTranslations('sharedUi.pageLoadFailure')
  const tEngine = useTranslations('sharedUi.platformUnavailable')
  const reason = () => {
    if (failure?.engineUnavailable) return tEngine('engineDescription')
    return failure?.kind === 'turned-off' ? t('turnedOff') : undefined
  }
  const home = useHomeAction()
  const back = backAction === 'home' ? home : backAction
  const { isRefreshing: pending, refresh } = useRouterRefresh()
  return (
    <StateView
      scope={scope}
      className={className}
      headingLevel={headingLevel}
      artwork={artwork}
      kind={retry ? 'unavailable' : 'not-found'}
      title={title}
      description={reason() ?? description ?? t('description')}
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
        ...(back ? [back] : [])
      ]}
    />
  )
}
