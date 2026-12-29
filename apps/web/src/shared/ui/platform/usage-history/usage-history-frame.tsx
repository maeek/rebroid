'use client'

import type { ReactNode } from 'react'
import { defaultMetricSampleSeconds } from '@rebroid/core/contracts/metric-values'
import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { useFailureText } from '@/hooks/use-failure-text'
import { PlatformResourceSection } from '@/shared/ui/platform/platform-resource-section'
import type { HostMetrics } from '@rebroid/core/contracts/metrics'

type History = Pick<HostMetrics, 'retentionDays' | 'sampleSeconds' | 'keepsHistory'>

const historyText = (history: History | undefined, t: ReturnType<typeof useTranslations<'sharedUi.usageHistory'>>) => {
  if (!history?.retentionDays) return ' '
  // An older agent does not say how often it measures.
  const seconds = history.sampleSeconds ?? defaultMetricSampleSeconds
  if (history.keepsHistory === false) return t('notKept', { seconds })
  return t('kept', { seconds, days: history.retentionDays })
}

/** The section around stored graphs, with the choice of how far they go back. */
export const UsageHistoryFrame = ({
  title,
  history,
  switcher,
  notice,
  error,
  children
}: {
  title: string
  /** How the host measures. It says nothing while it is away. */
  history?: History
  switcher: ReactNode
  /** Why there is little or nothing to see. */
  notice?: string | null
  error: unknown
  children: ReactNode
}) => {
  const t = useTranslations('sharedUi.usageHistory')
  const failureText = useFailureText()
  return (
    <PlatformResourceSection
      surface='plain'
      title={title}
      headingSpacing='compact'
      description={historyText(history, t)}
      actions={switcher}
      contentClassName='gap-3'
    >
      {error ? (
        <Notice
          tone='danger'
          title={failureText.message(error, t('failed'))}
        />
      ) : null}
      {notice ? (
        <Notice
          tone='info'
          title={notice}
        />
      ) : null}
      {children}
    </PlatformResourceSection>
  )
}
