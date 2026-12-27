'use client'

import { Skeleton } from '@/components/ui/skeleton'
import { pagePath } from '@/shared/navigation/path'
import { ConsolePlayerSkeleton } from '@/shared/ui/console-player/console-player-skeleton'
import { ViewerWindow } from './viewer-window'

/** The window of a screen while its machine is read. */
export const ViewerWindowLoading = () => (
  <ViewerWindow
    backHref={pagePath('/machines')}
    name={
      <Skeleton
        as='span'
        className='block h-4 w-28'
      />
    }
  >
    <ConsolePlayerSkeleton />
  </ViewerWindow>
)
