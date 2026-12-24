'use client'

import { Skeleton } from '@/components/ui/skeleton'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { NewWorkspaceHeader } from './new-workspace-header'
import { imageGridClassName } from './new-workspace-page'

export const NewWorkspaceLoading = () => (
  <StandardPage>
    <NewWorkspaceHeader />
    <PageContent>
      <div
        aria-hidden
        className='grid gap-6'
      >
        <Skeleton className='h-9 rounded-control sm:max-w-md' />
        {[7, 6].map(cards => (
          <div
            key={cards}
            className='grid gap-3'
          >
            <Skeleton className='h-5 w-28' />
            <div className={imageGridClassName}>
              {Array.from({ length: cards }, (_, index) => (
                <Skeleton
                  key={index}
                  className='h-20 rounded-panel'
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </PageContent>
  </StandardPage>
)
