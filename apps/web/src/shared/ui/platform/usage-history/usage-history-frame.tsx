'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { useFailureText } from '@/hooks/use-failure-text'
import { PlatformResourceSection } from '@/shared/ui/platform/platform-resource-section'

/** The section around stored graphs, with the choice of how far they go back. */
export const UsageHistoryFrame = ({
  title,
  retentionDays,
  switcher,
  notice,
  error,
  children
}: {
  title: string
  /** Null while the host that keeps them is away. */
  retentionDays?: number | null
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
      description={retentionDays ? t('kept', { days: retentionDays }) : ' '}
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
