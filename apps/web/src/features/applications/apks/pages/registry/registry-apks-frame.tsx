'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'

/** The page around either list of APKs. */
export const RegistryApksFrame = ({ actions, children }: { actions?: ReactNode; children: ReactNode }) => {
  const t = useTranslations('applications.apks')
  return (
    <StandardPage
      gridToolbar
      className='gap-2'
    >
      <CompactPageHeader
        page='/registry/apks'
        description={t('description')}
        actions={actions}
      />
      <PageContent>{children}</PageContent>
    </StandardPage>
  )
}
