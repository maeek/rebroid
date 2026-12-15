'use client'

import type { ReactNode } from 'react'
import { Radio } from '@base-ui/react/radio'
import { Skeleton } from '@/components/ui/skeleton'
import { focusRingClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'

/** Lays out preview cards so theme and viewer cards share one column width. */
export const previewOptionGridClassName =
  'grid gap-2 grid-cols-[repeat(2,minmax(0,15rem))] @min-[48rem]/settings-panel:grid-cols-[repeat(4,minmax(0,15rem))]'

/**
 * One choice in a radio group, drawn as a picture of the result with its name underneath.
 * Selected and hover states match the network access cards.
 */
export const PreviewOptionCard = <Value extends string>({
  value,
  icon,
  title,
  preview
}: {
  value: Value
  icon: ReactNode
  title: string
  /** Decorative: the title names the choice. */
  preview: ReactNode
}) => (
  <Radio.Root
    value={value}
    className={cn(
      'group grid min-w-0 cursor-pointer content-start gap-1 rounded-control border border-control-border/35 bg-control/40 p-1.5 text-left transition-[background-color,border-color] duration-150 ease-out hover:border-control-border-strong/50 hover:bg-control-hover data-[checked]:border-primary/55 data-[checked]:bg-primary/8 data-[disabled]:cursor-not-allowed data-[disabled]:opacity-55 data-[disabled]:hover:border-control-border/35 data-[disabled]:hover:bg-control/40',
      focusRingClassName
    )}
  >
    <span
      aria-hidden='true'
      className='block h-26 overflow-hidden rounded-[calc(var(--radius-control)-0.375rem)] inset-ring inset-ring-control-border/35'
    >
      {preview}
    </span>
    <span className='flex min-h-9 min-w-0 items-center gap-3 px-1.5 pt-1.5 pb-1'>
      <span
        aria-hidden='true'
        className='grid size-8 shrink-0 place-items-center rounded-control bg-surface-band @max-[34rem]/settings-panel:hidden text-foreground-muted transition-colors duration-150 group-data-[checked]:bg-primary/15 group-data-[checked]:text-primary [&_svg]:size-[1.125rem]'
      >
        {icon}
      </span>
      <span className='min-w-0 flex-1 text-sm leading-5 font-medium break-words touch:text-base/6'>{title}</span>
      <span
        aria-hidden='true'
        className='grid size-4 shrink-0 place-items-center rounded-full border border-control-border-strong/65 transition-colors group-data-[checked]:border-primary'
      >
        <Radio.Indicator className='size-2 rounded-full bg-primary' />
      </span>
    </span>
  </Radio.Root>
)

/**
 * Stands in for cards while the page loads. Each placeholder keeps the card's frame and carries its title
 * invisibly, so it wraps and hides the icon exactly as the loaded card does.
 */
export const PreviewOptionCardPlaceholders = ({ titles }: { titles: readonly string[] }) => (
  <div
    aria-hidden='true'
    className={previewOptionGridClassName}
  >
    {titles.map(title => (
      <Skeleton
        key={title}
        className='grid min-w-0 content-start gap-1 border border-transparent p-1.5'
      >
        <span className='block h-26' />
        <span className='invisible flex min-h-9 min-w-0 items-center gap-3 px-1.5 pt-1.5 pb-1'>
          <span className='size-8 shrink-0 @max-[34rem]/settings-panel:hidden' />
          <span className='min-w-0 flex-1 text-sm leading-5 font-medium break-words touch:text-base/6'>{title}</span>
          <span className='size-4 shrink-0' />
        </span>
      </Skeleton>
    ))}
  </div>
)
