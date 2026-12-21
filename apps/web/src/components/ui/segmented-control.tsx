'use client'

import type { ReactNode } from 'react'
import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import { Skeleton } from '@/components/ui/skeleton'
import { focusRingClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'

export type SegmentedControlOption<Value extends string> = {
  value: Value
  label: ReactNode
  disabled?: boolean
}

/** Pill-shaped single choice for a few short, mutually exclusive options. */
export const SegmentedControl = <Value extends string>({
  value,
  options,
  onValueChange,
  disabled = false,
  size = 'md',
  className,
  id,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  'aria-describedby': ariaDescribedBy
}: {
  value: Value
  options: readonly SegmentedControlOption<Value>[]
  onValueChange: (value: Value) => void
  disabled?: boolean
  /** `sm` matches the height of small buttons, for toolbars. */
  size?: 'md' | 'sm'
  className?: string
  id?: string
  'aria-label'?: string
  'aria-labelledby'?: string
  'aria-describedby'?: string
}) => (
  <RadioGroup
    id={id}
    aria-label={ariaLabel}
    aria-labelledby={ariaLabelledBy}
    aria-describedby={ariaDescribedBy}
    value={value}
    disabled={disabled}
    onValueChange={(next: Value) => onValueChange(next)}
    className={cn(
      'inline-flex max-w-full flex-wrap gap-0.5 rounded-[1.25rem] border border-control-border/35 bg-control p-0.5 data-[disabled]:opacity-50',
      className
    )}
  >
    {options.map(option => (
      <Radio.Root
        key={option.value}
        value={option.value}
        disabled={option.disabled}
        className={cn(
          'inline-flex cursor-pointer items-center justify-center rounded-full font-medium whitespace-nowrap text-foreground-muted transition-[color,background-color,box-shadow] duration-150 ease-out hover:text-foreground data-[checked]:bg-control-hover data-[checked]:text-foreground data-[checked]:shadow-control data-[checked]:inset-ring data-[checked]:inset-ring-control-border-strong/45 oled:data-[checked]:bg-surface-floating-control data-[disabled]:pointer-events-none data-[disabled]:opacity-45',
          size === 'sm'
            ? 'min-h-6.5 px-2.5 text-xs touch:min-h-9 touch:px-3'
            : 'min-h-8 px-3 text-sm touch:min-h-11 touch:px-4',
          focusRingClassName
        )}
      >
        {option.label}
      </Radio.Root>
    ))}
  </RadioGroup>
)

/** Loading stand-in that takes the exact size the control will have, including when its options wrap. */
export const SegmentedControlPlaceholder = ({
  options,
  className
}: {
  options: readonly SegmentedControlOption<string>[]
  className?: string
}) => (
  <div
    aria-hidden='true'
    inert
    className={cn('relative inline-flex max-w-full', className)}
  >
    <SegmentedControl
      value=''
      options={options}
      onValueChange={() => {}}
      className={cn('invisible', className)}
    />
    <Skeleton className='absolute inset-0 rounded-[1.25rem]' />
  </div>
)
