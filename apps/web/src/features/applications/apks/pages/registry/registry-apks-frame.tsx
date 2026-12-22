import type { ReactNode } from 'react'
import { getTranslations } from 'next-intl/server'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'

export const RegistryApksFrame = async ({ children }: { children: ReactNode }) => {
  const t = await getTranslations('applications.apks')
  return (
    <StandardPage
      gridToolbar
      className='gap-2'
    >
      <CompactPageHeader
        page='/registry/apks'
        description={t('description')}
      />
      <PageContent>{children}</PageContent>
    </StandardPage>
  )
}
