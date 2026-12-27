'use client'

import { useSyncExternalStore } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { useCellHint } from './data-grid/data-grid-cell-hint'
import { DataGridEmpty } from './data-grid/data-grid-cells'

const subscribe = () => () => undefined
const clientSnapshot = () => true
const serverSnapshot = () => false

const clock = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } as const

/** The day, the 24-hour time and the full timestamp with its zone, in the active language and time zone. */
function formatTimestamp(format: ReturnType<typeof useFormatter>, value: string, showSeconds: boolean) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    const invalid = date.toString()
    return { day: invalid, time: invalid, full: invalid }
  }
  return {
    day: format.dateTime(date, { day: 'numeric', month: 'short', year: 'numeric' }),
    time: format.dateTime(date, showSeconds ? { ...clock, second: '2-digit' } : clock),
    full: format.dateTime(date, {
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

export const DateTimeValue = ({
  value,
  className,
  compact = false,
  showSeconds = false,
  emptyLabel
}: {
  value: string | null
  className?: string
  compact?: boolean
  showSeconds?: boolean
  emptyLabel?: string
}) => {
  const t = useTranslations('sharedUi.dateTime')
  const format = useFormatter()
  const hint = useCellHint()
  const hydrated = useSyncExternalStore(subscribe, clientSnapshot, serverSnapshot)
  if (!value)
    return (
      <DataGridEmpty
        label={emptyLabel ?? t('empty')}
        className={className}
      />
    )
  // A span, so the placeholder is valid inside paragraphs and labels.
  if (!hydrated)
    return (
      <Skeleton
        as='span'
        className='inline-block h-4 w-28 align-middle'
      />
    )
  const { day, time, full } = formatTimestamp(format, value, showSeconds)
  return (
    <time
      dateTime={value}
      {...hint(full)}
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
