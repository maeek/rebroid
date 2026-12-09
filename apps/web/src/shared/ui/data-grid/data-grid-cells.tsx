'use client'

import { useSyncExternalStore, type ReactNode } from 'react'
import { CopyButton } from '@/components/ui/copy-button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { formatUtcDate } from '@/lib/format'
import { formatRelativeTime } from '@/lib/relative-time'
import { cn } from '@/lib/utils'
import type { StatusBadgeTone } from '@/components/ui/status-badge'

// One shared minute clock keeps every relative time on the page in step without a timer per cell.
const minute = 60_000
const listeners = new Set<() => void>()
let timer: ReturnType<typeof setInterval> | undefined
const subscribeClock = (onChange: () => void) => {
  listeners.add(onChange)
  timer ??= setInterval(() => listeners.forEach(listener => listener()), minute)
  return () => {
    listeners.delete(onChange)
    if (listeners.size === 0) {
      clearInterval(timer)
      timer = undefined
    }
  }
}
const readClock = () => Math.floor(Date.now() / minute) * minute
const readServerClock = () => null

let exactFormat: Intl.DateTimeFormat | undefined
const formatExact = (date: Date) => {
  exactFormat ??= new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'medium' })
  return exactFormat.format(date)
}

/**
 * A time as "3 days ago", with the exact local time on hover. The server and the hydration pass show the UTC
 * date, so the browser's clock and time zone never disagree with the server's markup.
 */
export function DataGridTime({
  value,
  emptyLabel = 'No time recorded',
  className
}: {
  value: string | number | Date | null | undefined
  emptyLabel?: string
  className?: string
}) {
  const now = useSyncExternalStore(subscribeClock, readClock, readServerClock)
  const date = value === null || value === undefined || value === '' ? undefined : new Date(value)
  if (!date || Number.isNaN(date.getTime()))
    return (
      <span
        aria-label={emptyLabel}
        className='text-foreground-subtle'
      >
        —
      </span>
    )
  const relative = now === null ? undefined : formatRelativeTime(date, now)
  return (
    <time
      dateTime={typeof value === 'string' ? value : date.toISOString()}
      title={now === null ? undefined : formatExact(date)}
      className={cn('whitespace-nowrap text-sm tabular-nums text-foreground-muted', className)}
    >
      {relative ?? formatUtcDate(date)}
    </time>
  )
}

const statusDot: Record<StatusBadgeTone, string> = {
  neutral: 'bg-foreground-subtle',
  info: 'bg-info',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger'
}

/** A state as a coloured dot and a word: quieter than a pill, and the colour still carries the tone. */
export function DataGridStatus({
  tone = 'neutral',
  pulse = false,
  title,
  className,
  children
}: {
  tone?: StatusBadgeTone
  /** What the state means, on hover. */
  title?: string
  /** For states that are still changing, such as running or stopping. */
  pulse?: boolean
  className?: string
  children: ReactNode
}) {
  return (
    <span
      data-tone={tone}
      title={title}
      className={cn(
        'inline-flex min-w-0 items-center gap-2 text-sm',
        tone === 'neutral' ? 'text-foreground-muted' : 'text-foreground',
        className
      )}
    >
      <span
        aria-hidden
        className={cn('size-2 shrink-0 rounded-full', statusDot[tone], pulse && 'motion-safe:animate-pulse')}
      />
      <span className='truncate'>{children}</span>
    </span>
  )
}

/** At most `max` chips, then "+n" with the rest on hover, so a long list never stretches the row. */
export function DataGridTags({
  items,
  max = 2,
  className
}: {
  items: readonly { key: string; label: string; node: ReactNode }[]
  max?: number
  className?: string
}) {
  if (items.length === 0) return <span className='text-foreground-subtle'>—</span>
  const shown = items.length > max + 1 ? items.slice(0, max) : items
  const rest = items.slice(shown.length)
  return (
    <span className={cn('flex min-w-0 flex-wrap items-center gap-1.5', className)}>
      {shown.map(item => (
        <span
          key={item.key}
          className='min-w-0 max-w-full'
        >
          {item.node}
        </span>
      ))}
      {rest.length > 0 ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type='button'
              aria-label={`${rest.length} more: ${rest.map(item => item.label).join(', ')}`}
              className='rounded-control border border-surface-border/60 bg-surface-band/65 px-2 py-0.5 text-xs tabular-nums text-foreground-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
            >
              +{rest.length}
            </button>
          </TooltipTrigger>
          <TooltipContent className='max-w-xs'>{rest.map(item => item.label).join(', ')}</TooltipContent>
        </Tooltip>
      ) : null}
    </span>
  )
}

/** An identifier shortened to 12 characters, with the full value on hover and a copy button beside it. */
export function DataGridId({
  value,
  display = value.slice(0, 12),
  label = 'Copy ID',
  className
}: {
  value: string
  display?: string
  label?: string
  className?: string
}) {
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-0.5', className)}>
      <span
        title={value}
        className='truncate font-mono text-xs text-foreground-muted'
      >
        {display}
      </span>
      <span data-grid-copy=''>
        <CopyButton
          value={value}
          label={label}
          iconOnly
          className='size-6 [&_svg]:size-3.5'
        />
      </span>
    </span>
  )
}
