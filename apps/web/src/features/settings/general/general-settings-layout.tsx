import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'

export const GeneralSettingsLayout = ({ children }: { children: ReactNode }) => {
  const t = useTranslations('settingsGeneral')
  return (
    <StandardPage className='gap-2'>
      <PageHeader
        page='/account/preferences'
        description={t('page.description')}
      />
      <PageContent>{children}</PageContent>
    </StandardPage>
  )
}
