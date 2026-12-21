import type { ComponentProps, ReactNode } from 'react'
import { cn } from '@/lib/utils'

export type TimelineTone = 'primary' | 'success' | 'warning' | 'muted'

const markerClassName: Record<TimelineTone, string> = {
  primary: 'border-primary/45 bg-primary/15 text-primary',
  success: 'border-success/45 bg-success/15 text-success',
  warning: 'border-warning/45 bg-warning/15 text-warning',
  muted: 'border-surface-border bg-surface-band text-foreground-muted'
}

/**
 * Events or layers in order, each with a marker on a vertical rail and its content beside it, after reUI's timeline.
 * Keep each `TimelineItem` a direct child, so the rail stops at the last one.
 */
export const Timeline = ({ className, ...props }: ComponentProps<'ol'>) => (
  <ol
    className={cn('grid', className)}
    {...props}
  />
)

export const TimelineItem = ({
  marker,
  tone = 'muted',
  className,
  children,
  ...props
}: Omit<ComponentProps<'li'>, 'children'> & {
  /** An icon inside the marker; a dot without one. */
  marker?: ReactNode
  tone?: TimelineTone
  children: ReactNode
}) => (
  <li
    className={cn(
      'group/timeline relative grid grid-cols-[1.75rem_minmax(0,1fr)] gap-x-3',
      "after:absolute after:top-8 after:bottom-1 after:left-[0.875rem] after:w-px after:-translate-x-1/2 after:bg-surface-border/70 after:content-[''] last:after:hidden",
      className
    )}
    {...props}
  >
    <span
      aria-hidden
      className={cn(
        'relative z-[1] mt-0.5 grid size-7 place-items-center rounded-full border [&_svg]:size-3.5',
        markerClassName[tone]
      )}
    >
      {marker ?? <span className='size-1.5 rounded-full bg-current' />}
    </span>
    <div className='grid min-w-0 gap-1 pb-5 group-last/timeline:pb-0'>{children}</div>
  </li>
)
