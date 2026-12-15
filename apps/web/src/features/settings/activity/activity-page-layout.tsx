import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'

export const ActivityPageLayout = ({ children }: { children: ReactNode }) => {
  const t = useTranslations('settingsActivity.page')
  return (
    <StandardPage
      gridToolbar
      className='gap-2'
    >
      <PageHeader
        section={{ label: t('section'), href: '/admin' }}
        title={t('title')}
        description={t('description')}
      />
      <PageContent className='gap-3'>{children}</PageContent>
    </StandardPage>
  )
}
