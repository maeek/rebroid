'use client'

import { type ReactNode } from 'react'
import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import { controlHoverClassName, controlSurfaceClassName, focusRingClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'

/** A grid of large choices, each a radio. Every tile has the same height and one line per text. */
export const ChoiceTiles = <Value extends string>({
  label,
  value,
  onValueChange,
  options,
  disabled,
  className
}: {
  label: string
  value: Value
  onValueChange: (value: Value) => void
  options: readonly {
    value: Value
    title: string
    detail?: ReactNode
    badge?: ReactNode
    leading?: ReactNode
    disabled?: boolean
  }[]
  disabled?: boolean
  className?: string
}) => (
  <RadioGroup
    aria-label={label}
    disabled={disabled}
    value={value}
    onValueChange={(next: Value) => onValueChange(next)}
    className={cn('grid gap-2.5', className)}
  >
    {options.map(option => (
      <Radio.Root
        key={option.value}
        value={option.value}
        disabled={option.disabled}
        className={cn(
          controlSurfaceClassName,
          controlHoverClassName,
          focusRingClassName,
          '@container/tile flex h-16 min-w-0 cursor-pointer items-center gap-3 rounded-control px-3.5 text-start motion-safe:transition-[background-color,border-color,box-shadow]',
          'data-[checked]:border-primary/70 data-[checked]:bg-primary/10 data-[checked]:inset-ring data-[checked]:inset-ring-primary/35',
          'data-[disabled]:pointer-events-none data-[disabled]:opacity-50'
        )}
      >
        {option.leading}
        <span className='grid min-w-0 flex-1 gap-0.5'>
          <span className='flex min-w-0 items-center gap-2'>
            <span
              className='truncate text-sm font-medium'
              title={option.title}
            >
              {option.title}
            </span>
            {option.badge}
          </span>
          {option.detail ? <span className='truncate text-xs text-foreground-muted'>{option.detail}</span> : null}
        </span>
      </Radio.Root>
    ))}
  </RadioGroup>
)
