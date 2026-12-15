'use client'

import { useSyncExternalStore } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

const subscribe = () => () => undefined
const clientSnapshot = () => true
const serverSnapshot = () => false

function createFormatters() {
  const clock = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } as const
  return {
    day: new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }),
    minutes: new Intl.DateTimeFormat('en-GB', clock),
    seconds: new Intl.DateTimeFormat('en-GB', { ...clock, second: '2-digit' }),
    full: new Intl.DateTimeFormat(undefined, {
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
      timeZoneName: 'long'
    })
  }
}

// Grid cells share the browser's locale formatters after hydration.
let formatters: ReturnType<typeof createFormatters>
function formatTimestamp(value: string, showSeconds: boolean) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    const invalid = date.toString()
    return { day: invalid, time: invalid, full: invalid }
  }
  formatters ??= createFormatters()
  return {
    day: formatters.day.format(date),
    time: (showSeconds ? formatters.seconds : formatters.minutes).format(date),
    full: formatters.full.format(date)
  }
}

export const DateTimeValue = ({
  value,
  className,
  compact = false,
  showSeconds = false,
  emptyLabel = 'No timestamp recorded'
}: {
  value: string | null
  className?: string
  compact?: boolean
  showSeconds?: boolean
  emptyLabel?: string
}) => {
  const hydrated = useSyncExternalStore(subscribe, clientSnapshot, serverSnapshot)
  if (!value)
    return (
      <span
        aria-label={emptyLabel}
        className={cn('text-foreground-subtle', className)}
      >
        —
      </span>
    )
  // A span, so the placeholder is valid inside paragraphs and labels.
  if (!hydrated)
    return (
      <Skeleton
        as='span'
        className='inline-block h-4 w-28 align-middle'
      />
    )
  const { day, time, full } = formatTimestamp(value, showSeconds)
  return (
    <time
      dateTime={value}
      title={full}
      aria-label={full}
      className={cn(compact ? 'text-xs tabular-nums text-foreground-muted' : 'grid gap-1 tabular-nums', className)}
    >
      {compact ? (
        `${day} · ${time}`
      ) : (
        <>
          <span>{day}</span>
          <span className='text-xs text-foreground-muted'>{time}</span>
        </>
      )}
    </time>
  )
}
