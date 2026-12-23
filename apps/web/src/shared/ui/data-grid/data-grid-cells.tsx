'use client'

import type { ReactNode } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import { CopyButton } from '@/components/ui/copy-button'
import { StatusDot } from '@/components/ui/status-dot'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useMinuteClock } from '@/hooks/use-minute-clock'
import { useFormatters } from '@/lib/use-formatters'
import { cn } from '@/lib/utils'
import type { BadgeTone } from '@/components/ui/badge'

/**
 * A time as "3 days ago", with the exact local time on hover. The server and the hydration pass show the UTC
 * date, so the browser's clock and time zone never disagree with the server's markup.
 */
export function DataGridTime({
  value,
  emptyLabel,
  className
}: {
  value: string | number | Date | null | undefined
  emptyLabel?: string
  className?: string
}) {
  const t = useTranslations('sharedUi.dataGrid')
  const intl = useFormatter()
  const format = useFormatters()
  const now = useMinuteClock()
  const date = value === null || value === undefined || value === '' ? undefined : new Date(value)
  if (!date || Number.isNaN(date.getTime()))
    return (
      <span
        aria-label={emptyLabel ?? t('noTime')}
        className='text-foreground-subtle'
      >
        {'—'}
      </span>
    )
  // The clock moves once a minute, so what has just happened can be later than it.
  const isJustNow = now !== null && date.getTime() > now && date.getTime() - now < 60_000
  const relative = now === null ? undefined : format.relativeTime(date, isJustNow ? date.getTime() : now)
  return (
    <time
      dateTime={typeof value === 'string' ? value : date.toISOString()}
      title={now === null ? undefined : intl.dateTime(date, { dateStyle: 'medium', timeStyle: 'medium' })}
      className={cn('whitespace-nowrap text-sm tabular-nums text-foreground-muted', className)}
    >
      {relative ?? format.dateTime(date)}
    </time>
  )
}

/** The cell of a value that does not exist: a muted `--`, read as "No value" by screen readers. */
export function DataGridEmpty({ className }: { className?: string }) {
  const t = useTranslations('sharedUi.dataGrid')
  return (
    <span
      aria-label={t('noValue')}
      className={cn('text-foreground-subtle', className)}
    >
      {'--'}
    </span>
  )
}

/** A state as a coloured dot and a word: quieter than a pill, and the colour still carries the tone. */
export function DataGridStatus({
  tone = 'neutral',
  pulse = false,
  title,
  className,
  children
}: {
  tone?: BadgeTone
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
      <StatusDot
        tone={tone}
        pulse={pulse}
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
  const t = useTranslations('sharedUi.dataGrid')
  if (items.length === 0) return <span className='text-foreground-subtle'>{'—'}</span>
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
              aria-label={t('moreTags', { count: rest.length, tags: rest.map(item => item.label).join(', ') })}
              className='rounded-control border border-surface-border/60 bg-surface-band/65 px-2 py-0.5 text-xs tabular-nums text-foreground-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
            >
              {t('moreCount', { count: rest.length })}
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
  label,
  className
}: {
  value: string
  display?: string
  label?: string
  className?: string
}) {
  const t = useTranslations('sharedUi.dataGrid')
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
          label={label ?? t('copyId')}
          iconOnly
          className='size-6 [&_svg]:size-3.5'
        />
      </span>
    </span>
  )
}
