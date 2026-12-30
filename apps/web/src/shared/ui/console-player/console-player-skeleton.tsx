'use client'

import { useContext } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { ViewerTopBar } from '@/shared/ui/device-page/viewer-top-bar'
import { playerScreenClassName } from './use-player-layout'

/**
 * The player's frame and its dark screen, out of which the console's own first picture grows. Without `toolbar` it is
 * the place of the message that a machine shows while it is off.
 */
export const ConsolePlayerSkeleton = ({ toolbar = true }: { toolbar?: boolean }) => {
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
      {inPage || !toolbar ? null : (
        <div className='flex min-h-10 items-center justify-between border-b border-border/60 px-3 touch:min-h-11'>
          <Skeleton className='h-4 w-24' />
          <Skeleton className='h-4 w-32' />
        </div>
      )}
      <div className={cn('bg-black', inPage ? 'min-h-0 flex-1' : playerScreenClassName)} />
    </div>
  )
}
