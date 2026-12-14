import { cn } from '@/lib/utils'
import type { BadgeTone } from '@/components/ui/badge'

export type StatusDotTone = BadgeTone | 'primary'

const toneClassName: Record<Exclude<StatusDotTone, 'neutral'>, string> = {
  primary: 'bg-primary',
  info: 'bg-info',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger'
}

const neutralClassName = { muted: 'bg-foreground-muted', subtle: 'bg-foreground-subtle' } as const

const sizeClassName = { sm: 'size-1.5', md: 'size-2' } as const

type StatusDotStyle = {
  tone?: StatusDotTone
  /** The grey of the neutral tone: `subtle` for quiet surfaces, `muted` where it sits beside muted text. */
  neutral?: keyof typeof neutralClassName
  size?: keyof typeof sizeClassName
  /** For states that are still changing, such as connecting or following. */
  pulse?: boolean
}

/** The classes of a status dot, for an element that must carry them itself, such as a labelled `role='img'`. */
export const statusDotClassName = ({ tone, neutral = 'subtle', size = 'md', pulse = false }: StatusDotStyle) => {
  let colorClassName: string | undefined
  if (tone === 'neutral') colorClassName = neutralClassName[neutral]
  else if (tone) colorClassName = toneClassName[tone]
  return cn('shrink-0 rounded-full', sizeClassName[size], colorClassName, pulse && 'motion-safe:animate-pulse')
}

/** A small coloured dot for a state. Leave `tone` out to colour it through `className`, such as `bg-current`. */
export const StatusDot = ({ className, ...style }: StatusDotStyle & { className?: string }) => (
  <span
    aria-hidden
    className={cn(statusDotClassName(style), className)}
  />
)
