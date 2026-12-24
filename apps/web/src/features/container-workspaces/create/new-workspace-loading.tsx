'use client'

import { Skeleton } from '@/components/ui/skeleton'
import { createPageClassName, createPageGridClassName } from '@/shared/ui/create-summary'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { NewWorkspaceHeader } from './new-workspace-header'

export const NewWorkspaceLoading = () => (
  <StandardPage>
    <NewWorkspaceHeader />
    <PageContent>
      <div className={createPageClassName}>
        <div className={createPageGridClassName}>
          <div className='grid gap-5'>
            <Skeleton className='h-36 rounded-panel' />
            <Skeleton className='h-36 rounded-panel' />
            <Skeleton className='h-44 rounded-panel' />
          </div>
          <Skeleton className='h-72 rounded-panel max-lg:hidden @max-[60rem]/create:hidden' />
        </div>
      </div>
    </PageContent>
  </StandardPage>
)
