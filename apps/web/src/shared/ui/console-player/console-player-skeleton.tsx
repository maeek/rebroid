'use client'

import { useContext } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { ViewerTopBar } from '@/shared/ui/device-page/viewer-top-bar'
import { playerScreenClassName } from './use-player-layout'

/** The player's frame, so nothing moves when the console takes its place. */
export const ConsolePlayerSkeleton = () => {
  const inPage = useContext(ViewerTopBar) !== null
  return (
    <div
      aria-hidden
      data-slot='console-player-skeleton'
      className={cn(
        'flex w-full min-w-0 flex-col overflow-hidden bg-surface',
        inPage ? 'h-full min-h-0' : 'rounded-panel border border-border/60'
      )}
    >
      {inPage ? null : (
        <div className='flex min-h-10 items-center justify-between border-b border-border/60 px-3 touch:min-h-11'>
          <Skeleton className='h-4 w-24' />
          <Skeleton className='h-4 w-32' />
        </div>
      )}
      <Skeleton className={cn('rounded-none', inPage ? 'min-h-0 flex-1' : playerScreenClassName)} />
    </div>
  )
}
