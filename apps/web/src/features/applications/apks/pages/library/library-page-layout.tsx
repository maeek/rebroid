import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'

export const ApkLibraryPageLayout = ({
  children,
  toolbar,
  views
}: {
  children: ReactNode
  toolbar: ReactNode
  views?: ReactNode
}) => {
  const t = useTranslations('applications.apks.registry')
  return (
    <StandardPage
      gridToolbar
      className='gap-2'
    >
      <PageHeader
        title={t('title')}
        meta={views}
        breadcrumbTools={toolbar}
      />
      <PageContent>{children}</PageContent>
    </StandardPage>
  )
}
