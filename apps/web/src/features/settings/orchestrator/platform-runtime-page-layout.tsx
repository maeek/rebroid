import type { ReactNode } from 'react'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PlatformRuntimeHeader } from './platform-runtime-header'

export const PlatformRuntimePageLayout = ({ children }: { children: ReactNode }) => (
  <StandardPage className='gap-2'>
    <PlatformRuntimeHeader />
    <PageContent>{children}</PageContent>
  </StandardPage>
)
