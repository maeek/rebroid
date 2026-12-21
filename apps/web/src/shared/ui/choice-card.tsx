import type { ReactNode } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import type { BadgeTone } from '@/components/ui/badge'

const cardTones: Record<BadgeTone, { border: string; icon: string }> = {
  neutral: { border: 'border-control-border/35', icon: 'bg-surface-band text-foreground-muted' },
  info: { border: 'border-control-border/35', icon: 'bg-info/12 text-info' },
  success: { border: 'border-control-border/35', icon: 'bg-success/12 text-success' },
  warning: { border: 'border-warning/45', icon: 'bg-warning/14 text-warning' },
  danger: { border: 'border-danger/45', icon: 'bg-danger/12 text-danger' }
}

/**
 * The thing chosen for a setting, as a card: its icon tinted by state, its name and a line about it, and the control
 * that changes it (usually a Change menu). Dashed while nothing is chosen.
 */
export const ChoiceCard = ({
  tone = 'neutral',
  dashed = false,
  icon,
  title,
  description,
  action
}: {
  tone?: BadgeTone
  dashed?: boolean
  icon: ReactNode
  title: ReactNode
  description: ReactNode
  action?: ReactNode
}) => (
  <div
    className={cn(
      'flex min-w-0 flex-wrap items-center gap-3 rounded-control border p-3',
      dashed ? 'border-dashed border-control-border/55' : cn('bg-control/40', cardTones[tone].border)
    )}
  >
    <span
      aria-hidden='true'
      className={cn(
        'grid size-9 shrink-0 place-items-center rounded-control [&_svg]:size-[1.125rem]',
        cardTones[tone].icon
      )}
    >
      {icon}
    </span>
    <div className='grid min-w-48 flex-1 gap-0.5'>
      <div className='flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm leading-5 font-medium touch:text-base/6'>
        {title}
      </div>
      <p className='text-xs leading-relaxed text-foreground-muted touch:text-sm/5'>{description}</p>
    </div>
    {action ? <div className='ml-auto shrink-0'>{action}</div> : null}
  </div>
)

/** Holds a choice card's place while its options load, so nothing moves when they arrive. */
export const ChoiceCardSkeleton = () => (
  <div
    aria-hidden='true'
    className='flex items-center gap-3 rounded-control border border-control-border/35 p-3'
  >
    <Skeleton className='size-9 rounded-control' />
    <div className='grid flex-1 gap-2'>
      <Skeleton className='h-3.5 w-2/5' />
      <Skeleton className='h-3 w-3/4' />
    </div>
    <Skeleton className='h-8 w-24 rounded-control' />
  </div>
)
