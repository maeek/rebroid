'use client'

import { type ReactNode } from 'react'
import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import { IconCheck } from '@tabler/icons-react'
import { controlHoverClassName, focusRingClassName, quietControlSurfaceClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'

/** The round mark of a large choice: an empty ring that fills with a check. Place it inside a `Radio.Root`. */
const ChoiceMark = ({ className }: { className?: string }) => (
  <span
    aria-hidden='true'
    className={cn(
      'grid size-4.5 shrink-0 place-items-center rounded-full border border-control-edge bg-control',
      className
    )}
  >
    <Radio.Indicator className='-m-px grid size-4.5 place-items-center rounded-full bg-primary text-primary-foreground'>
      <IconCheck
        className='size-3'
        stroke={3}
      />
    </Radio.Indicator>
  </span>
)

/** One large choice of a `RadioGroup`: the surface, the selected look and the mark every radio card shares. */
export const ChoiceCard = <Value,>({
  children,
  className,
  markClassName,
  ...props
}: Omit<Radio.Root.Props<Value>, 'className'> & { className?: string; markClassName?: string }) => (
  <Radio.Root
    {...props}
    className={cn(
      quietControlSurfaceClassName,
      controlHoverClassName,
      focusRingClassName,
      'relative flex min-h-16 min-w-0 cursor-pointer items-center gap-3 rounded-control px-3.5 py-3 text-start motion-safe:transition-[background-color,border-color,box-shadow]',
      'data-[checked]:border-primary data-[checked]:bg-primary/10 data-[checked]:inset-ring data-[checked]:inset-ring-primary',
      'data-[disabled]:pointer-events-none data-[disabled]:opacity-50',
      className
    )}
  >
    {children}
    <ChoiceMark className={markClassName} />
  </Radio.Root>
)

/** The text of a large choice: its name, an optional badge and up to two lines about it. */
export const ChoiceCardText = ({ title, detail, badge }: { title: string; detail?: ReactNode; badge?: ReactNode }) => (
  <span className='grid min-w-0 flex-1 gap-0.5'>
    <span className='flex min-w-0 items-center gap-2'>
      <span
        className='truncate text-sm font-medium'
        title={title}
      >
        {title}
      </span>
      {badge}
    </span>
    {detail ? <span className='text-xs leading-4.5 text-foreground-muted'>{detail}</span> : null}
  </span>
)

/** A grid of large choices, each a radio. Tiles in one row share a height. */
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
      <ChoiceCard
        key={option.value}
        value={option.value}
        disabled={option.disabled}
        className='@container/tile'
      >
        {option.leading}
        <ChoiceCardText
          title={option.title}
          detail={option.detail}
          badge={option.badge}
        />
      </ChoiceCard>
    ))}
  </RadioGroup>
)
