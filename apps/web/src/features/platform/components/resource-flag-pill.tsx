import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

const toneClassName = {
  primary: 'bg-primary/10 text-primary',
  neutral: 'bg-surface-band text-foreground',
  warning: 'bg-warning/15 text-warning',
  danger: 'bg-danger/15 text-danger'
} as const

/** A small borderless flag on a Docker resource row, such as "managed" or "orphaned". */
export const ResourceFlagPill = ({
  tone,
  className,
  ...props
}: ComponentProps<'span'> & { tone: keyof typeof toneClassName }) => (
  <span
    {...props}
    className={cn('shrink-0 rounded-full px-2 py-0.5 text-xs', toneClassName[tone], className)}
  />
)
