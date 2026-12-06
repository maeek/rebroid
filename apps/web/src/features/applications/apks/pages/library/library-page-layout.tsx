import type { ReactNode } from 'react'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'

export const ApkLibraryPageLayout = ({ children, toolbar }: { children: ReactNode; toolbar: ReactNode }) => (
  <StandardPage
    gridToolbar
    className='gap-2'
  >
    <PageHeader
      section={{ label: 'Administration', href: '/admin' }}
      title='APK review'
      breadcrumbTools={toolbar}
    />
    <PageContent>{children}</PageContent>
  </StandardPage>
)
