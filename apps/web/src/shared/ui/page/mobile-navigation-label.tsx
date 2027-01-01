import type { ElementType } from 'react'
import { focusRingClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'

export const destinationClassName = cn(
  focusRingClassName,
  'group/destination flex min-h-11 min-w-0 touch-manipulation flex-col items-center justify-center gap-1 rounded-control text-2xs leading-3 font-medium text-foreground-muted motion-safe:transition-colors hover:text-foreground disabled:pointer-events-none disabled:opacity-40 aria-[current]:text-primary data-[popup-open]:text-primary'
)

const destinationIconClassName = cn(
  'grid h-6 w-9 shrink-0 place-items-center rounded-control',
  'group-hover/destination:bg-foreground/8 group-aria-[current]/destination:bg-primary/6',
  'group-data-[popup-open]/destination:bg-primary/6 motion-safe:transition-[background-color,scale]',
  'motion-safe:group-active/destination:scale-95'
)

export function MobileNavigationLabel({
  icon: Icon,
  label
}: {
  icon: ElementType<{ className?: string }>
  label: string
}) {
  return (
    <>
      <span
        data-slot='mobile-navigation-icon'
        aria-hidden='true'
        className={destinationIconClassName}
      >
        <Icon className='size-5' />
      </span>
      <span className='max-w-full overflow-x-clip text-center text-ellipsis whitespace-nowrap'>{label}</span>
    </>
  )
}
