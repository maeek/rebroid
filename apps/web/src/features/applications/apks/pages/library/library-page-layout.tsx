import type { ReactNode } from 'react'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'

export const ApkLibraryPageLayout = ({ children, actions }: { children: ReactNode; actions?: ReactNode }) => (
  <StandardPage
    gridToolbar
    className='gap-2'
  >
    <PageHeader
      section={{ label: 'Administration' }}
      title='APK library'
      actions={actions}
    />
    <PageContent>{children}</PageContent>
  </StandardPage>
)
