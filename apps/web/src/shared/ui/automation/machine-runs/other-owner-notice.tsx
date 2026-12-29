'use client'

import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'

/** Stands on the Workflows tab of a machine that an administrator sees and another account owns. */
export const OtherOwnerNotice = () => {
  const t = useTranslations('automationRuns.machine.otherOwner')
  return (
    <Notice
      title={t('title')}
      description={t('description')}
    />
  )
}
