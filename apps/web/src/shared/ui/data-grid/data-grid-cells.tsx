'use client'

import { useSyncExternalStore } from 'react'
import { CopyButton } from '@/components/ui/copy-button'
import { formatUtcDate, formatUtcTime } from '@/lib/format'
import { formatRelativeTime } from '@/lib/relative-time'
import { cn } from '@/lib/utils'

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

/**
 * A time as "3 days ago", with the exact UTC time on hover. The server and first paint show the date, so the
 * relative text never disagrees with hydration.
 */
export function DataGridTime({
  value,
  className
}: {
  value: string | number | Date | null | undefined
  className?: string
}) {
  const now = useSyncExternalStore(subscribeClock, readClock, readServerClock)
  if (value === null || value === undefined || value === '') return <span className='text-foreground-muted'>—</span>
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return <span className='text-foreground-muted'>—</span>
  const exact = `${formatUtcDate(date)} ${formatUtcTime(date)} UTC`
  return (
    <time
      dateTime={date.toISOString()}
      title={exact}
      className={cn('text-sm text-foreground-muted', className)}
    >
      {(now !== null && formatRelativeTime(date, now)) || formatUtcDate(date)}
    </time>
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
