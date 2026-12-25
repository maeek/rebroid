'use client'

import { Skeleton } from '@/components/ui/skeleton'
import { consoleHeightStyle } from './console-height'
import { useConsoleHeight } from './console-preferences'

/** The player's frame at the height it was last given, so nothing moves when the console takes its place. */
export const ConsolePlayerSkeleton = () => {
  const [height] = useConsoleHeight()
  return (
    <div
      aria-hidden
      data-slot='console-player-skeleton'
      className='flex w-full min-w-0 flex-col overflow-hidden rounded-panel border border-border/60 bg-surface'
    >
      <div className='flex min-h-10 items-center touch:min-h-11.25 justify-between border-b border-border/60 px-3'>
        <Skeleton className='h-4 w-24' />
        <Skeleton className='h-4 w-32' />
      </div>
      <Skeleton
        className='rounded-none'
        style={consoleHeightStyle(height)}
      />
      <div className='h-4' />
    </div>
  )
}
