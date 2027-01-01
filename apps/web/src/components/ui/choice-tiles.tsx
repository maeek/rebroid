'use client'

import { useId, type ReactNode } from 'react'
import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import { IconCheck } from '@tabler/icons-react'
import { Skeleton } from '@/components/ui/skeleton'
import {
  chosenSurfaceClassName,
  controlHoverClassName,
  controlSurfaceClassName,
  focusRingClassName
} from '@/components/ui/surface'
import { cn } from '@/lib/utils'

export type ChoiceTile<Value extends string> = {
  value: Value
  title: string
  /** Up to two lines that tell this choice from the others. */
  detail?: ReactNode
  badge?: ReactNode
  /** An icon before the text: a bare glyph, or a tile that is the choice's own picture. */
  leading?: ReactNode
  /** A decorative picture of the result, above the text. */
  preview?: ReactNode
  /** Facts under the text. */
  extra?: ReactNode
  disabled?: boolean
}

/** The round mark of a large choice: an empty ring that fills with a check. */
const ChoiceMark = () => (
  <span
    aria-hidden='true'
    className='grid size-4.5 shrink-0 place-items-center rounded-full border border-control-edge bg-control'
  >
    <Radio.Indicator className='-m-px grid size-4.5 place-items-center rounded-full bg-primary text-primary-foreground'>
      <IconCheck
        className='size-3'
        stroke={3}
      />
    </Radio.Indicator>
  </span>
)

const Tile = <Value extends string>({
  tile: { value, title, detail, badge, leading, preview, extra, disabled },
  className,
  previewClassName
}: {
  tile: ChoiceTile<Value>
  className?: string
  previewClassName?: string
}) => {
  const id = useId()
  const describedBy = [badge && 'badge', detail && 'detail', extra && 'extra']
    .filter(Boolean)
    .map(part => `${id}-${part}`)
    .join(' ')
  return (
    <Radio.Root
      value={value}
      disabled={disabled}
      aria-labelledby={`${id}-title`}
      aria-describedby={describedBy || undefined}
      className={cn(
        controlSurfaceClassName,
        controlHoverClassName,
        chosenSurfaceClassName,
        focusRingClassName,
        'group/tile @container/tile grid min-w-0 cursor-pointer rounded-control text-start motion-safe:transition-[background-color,border-color,box-shadow]',
        preview ? 'content-start gap-1 p-1.5' : 'min-h-16 content-center gap-3 px-3.5 py-3',
        'data-[disabled]:pointer-events-none data-[disabled]:opacity-50',
        className
      )}
    >
      {preview ? (
        <span
          aria-hidden='true'
          className={cn(
            'block h-26 overflow-hidden rounded-[calc(var(--radius-control)-0.375rem)] inset-ring inset-ring-control-border/35',
            previewClassName
          )}
        >
          {preview}
        </span>
      ) : null}
      <span className={cn('flex min-w-0 items-center gap-3', preview && 'min-h-9 px-1.5 pt-1.5 pb-1')}>
        {leading ? (
          <span
            aria-hidden='true'
            className='grid shrink-0 place-items-center text-foreground-muted transition-colors duration-150 group-data-[checked]/tile:text-primary [&>svg]:size-5'
          >
            {leading}
          </span>
        ) : null}
        <span className='grid min-w-0 flex-1 gap-0.5'>
          <span className='flex min-w-0 items-center gap-2'>
            <span
              id={`${id}-title`}
              className='min-w-0 text-sm leading-5 font-medium break-words touch:text-base/6'
            >
              {title}
            </span>
            {badge ? (
              <span
                id={`${id}-badge`}
                className='contents *:shrink-0 *:whitespace-nowrap'
              >
                {badge}
              </span>
            ) : null}
          </span>
          {detail ? (
            <span
              id={`${id}-detail`}
              className='text-xs leading-4.5 text-foreground-muted touch:text-sm/5'
            >
              {detail}
            </span>
          ) : null}
        </span>
        <ChoiceMark />
      </span>
      {extra ? <span id={`${id}-extra`}>{extra}</span> : null}
    </Radio.Root>
  )
}

/** The one radio card of the app: large choices in a grid, for a few options that need a sentence or a picture. */
export const ChoiceTiles = <Value extends string>({
  label,
  value,
  onValueChange,
  options,
  disabled,
  className,
  previewClassName,
  'aria-labelledby': labelledBy,
  'aria-describedby': describedBy
}: {
  label?: string
  'aria-labelledby'?: string
  'aria-describedby'?: string
  /** Undefined or empty while nothing is chosen. */
  value: Value | '' | undefined
  onValueChange: (value: Value) => void
  options: readonly ChoiceTile<Value>[]
  disabled?: boolean
  className?: string
  /** For pictures that need another height or ground than the usual one. */
  previewClassName?: string
}) => (
  <RadioGroup
    aria-label={label}
    aria-labelledby={labelledBy}
    aria-describedby={describedBy}
    disabled={disabled}
    value={value ?? ''}
    onValueChange={next => onValueChange(next as Value)}
    className={cn('grid gap-2.5', className)}
  >
    {options.map(option => (
      <Tile
        key={option.value}
        tile={option}
        previewClassName={previewClassName}
      />
    ))}
  </RadioGroup>
)

/** Loading stand-in: each block takes the exact size its tile will have, including when the text wraps. */
export const ChoiceTilesPlaceholder = ({
  options,
  className,
  previewClassName
}: {
  options: readonly ChoiceTile<string>[]
  className?: string
  previewClassName?: string
}) => (
  <div
    aria-hidden='true'
    inert
    className={cn('grid gap-2.5', className)}
  >
    {options.map(option => (
      <div
        key={option.value}
        className='relative grid min-w-0'
      >
        <Tile
          tile={option}
          className='invisible'
          previewClassName={previewClassName}
        />
        <Skeleton className='absolute inset-0' />
      </div>
    ))}
  </div>
)
