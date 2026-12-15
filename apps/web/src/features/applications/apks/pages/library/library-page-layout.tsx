import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'

export const ApkLibraryPageLayout = ({ children, toolbar }: { children: ReactNode; toolbar: ReactNode }) => {
  const t = useTranslations('applications.apks.library')
  return (
    <StandardPage
      gridToolbar
      className='gap-2'
    >
      <PageHeader
        section={{ label: t('section'), href: '/admin' }}
        title={t('title')}
        breadcrumbTools={toolbar}
      />
      <PageContent>{children}</PageContent>
    </StandardPage>
  )
}
