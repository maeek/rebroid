'use client'

import type { ReactNode } from 'react'
import { Radio } from '@base-ui/react/radio'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

const sizeClassName = 'size-7 rounded-full touch:size-11'

/** The row that swatches wrap in. The padding leaves room for their focus ring. */
export const colorSwatchesClassName = 'flex flex-wrap gap-2.5 p-1'

/** A round colour to choose in a `RadioGroup`. Its name is only spoken and in the tooltip, so it is required. */
export const ColorSwatch = ({
  value,
  label,
  background,
  ink,
  className,
  children
}: {
  value: string
  label: string
  background?: string
  /** For what is drawn on the swatch, and for its edge where the class name asks for it. */
  ink?: string
  className?: string
  children?: ReactNode
}) => (
  <Radio.Root
    value={value}
    aria-label={label}
    title={label}
    className={cn(
      sizeClassName,
      'grid shrink-0 cursor-pointer place-items-center border border-black/10 shadow-control outline-2 outline-offset-2 outline-transparent transition-[outline-color,box-shadow] duration-150 ease-out',
      'focus-visible:ring-6 focus-visible:ring-ring/45 data-[checked]:outline-foreground',
      'data-[disabled]:pointer-events-none data-[disabled]:opacity-50',
      className
    )}
    style={{ backgroundColor: background, color: ink }}
  >
    {children}
  </Radio.Root>
)

export const ColorSwatchSkeleton = () => <Skeleton className={sizeClassName} />
