'use client'

import { useFormatter, useTranslations } from 'next-intl'
import { DiffuseTransition } from '@/components/ui/diffuse-transition'
import { Notice } from '@/components/ui/notice'

export type OverviewPart = 'recent' | 'activity' | 'capacity'

/** One message for every part of the overview that keeps its last values because a refresh failed. */
export const OverviewStaleNotice = ({
  parts,
  details,
  retry
}: {
  parts: OverviewPart[]
  details?: string | null
  retry: { onRetry: () => void; pending: boolean }
}) => {
  const t = useTranslations('platform.overview')
  const format = useFormatter()
  return (
    <DiffuseTransition
      state={parts.join(' ') || null}
      gap='2rem'
    >
      {parts.length ? (
        <Notice
          tone='warning'
          title={t('stale.title')}
          description={t('stale.description', { parts: format.list(parts.map(part => t(`${part}.title`))) })}
          details={details}
          retry={retry}
        />
      ) : null}
    </DiffuseTransition>
  )
}
