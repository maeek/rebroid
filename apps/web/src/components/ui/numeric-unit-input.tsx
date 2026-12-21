import type { ComponentProps } from 'react'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

export const NumericUnitInput = ({ unit, className, ...props }: ComponentProps<typeof Input> & { unit: string }) => (
  <div className='flex w-full max-w-72 items-center gap-3'>
    <Input
      {...props}
      className={cn('min-w-0 max-w-48', className)}
    />
    <span className='shrink-0 text-sm text-foreground-muted touch:text-base/6'>{unit}</span>
  </div>
)

/**
 * A number with its unit inside the box, so a column of them keeps one width whatever the units are. The unit hides
 * while the box is empty, where the placeholder speaks for the value instead.
 */
export const InlineUnitInput = ({
  unit,
  className,
  ...props
}: Omit<ComponentProps<typeof Input>, 'type'> & { unit: string }) => {
  const empty = props.value === '' || props.value === undefined
  const unitId = props.id && !empty ? `${props.id}-unit` : undefined
  return (
    <div className={cn('relative w-44 shrink-0', className)}>
      <Input
        {...props}
        aria-describedby={[props['aria-describedby'], unitId].filter(Boolean).join(' ') || undefined}
        type='number'
        // Room for the unit only while it shows, so an empty box has its whole width for the placeholder.
        style={empty ? undefined : { paddingInlineEnd: `calc(1.5rem + ${unit.length}ch)` }}
        className='tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none'
      />
      <span
        id={unitId}
        hidden={empty}
        className='pointer-events-none absolute inset-y-0 right-4 flex items-center text-sm text-foreground-muted touch:text-base/6'
      >
        {unit}
      </span>
    </div>
  )
}
