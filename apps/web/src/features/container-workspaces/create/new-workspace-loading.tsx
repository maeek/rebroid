'use client'

import { Skeleton } from '@/components/ui/skeleton'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { imageGridClassName } from './image-grid'
import { NewWorkspaceHeader } from './new-workspace-header'

export const NewWorkspaceLoading = () => (
  <StandardPage>
    <NewWorkspaceHeader />
    <PageContent>
      <div
        aria-hidden
        className='grid gap-6'
      >
        <Skeleton className='h-9 rounded-control sm:max-w-md touch:h-11' />
        <div className={imageGridClassName}>
          {Array.from({ length: 6 }, (_, index) => (
            <Skeleton
              key={index}
              className='h-32 rounded-panel'
            />
          ))}
        </div>
      </div>
    </PageContent>
  </StandardPage>
)
