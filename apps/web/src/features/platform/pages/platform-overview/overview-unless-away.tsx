'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { useStreamed } from '@/hooks/use-streamed'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import type { PageReadFailure, Streamed } from '@/shared/model/streamed'

/** The overview, or one failure in place of its panels once the orchestrator is known to be away. */
export const OverviewUnlessAway = ({
  outage,
  children
}: {
  outage: Streamed<PageReadFailure | null>
  children: ReactNode
}) => {
  const t = useTranslations('platformPages.overview')
  const tPages = useTranslations('shell.navigation.pages')
  const { data: failure } = useStreamed(outage)
  if (!failure) return children
  return (
    <PlatformRouteUnavailable
      title={tPages('administration')}
      requestId={failure.requestId}
      description={t('unavailableDescription')}
      backAction={null}
    />
  )
}
