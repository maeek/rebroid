'use client'

import type { ReactNode } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { CopyButton } from '@/components/ui/copy-button'
import { StatusDot } from '@/components/ui/status-dot'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useMinuteClock } from '@/hooks/use-minute-clock'
import { useFormatters } from '@/lib/use-formatters'
import { cn } from '@/lib/utils'
import { useCellHint } from './data-grid-cell-hint'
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
  const hint = useCellHint()
  const date = value === null || value === undefined || value === '' ? undefined : new Date(value)
  if (!date || Number.isNaN(date.getTime())) return <DataGridEmpty label={emptyLabel ?? t('noTime')} />
  // The clock moves once a minute, so what has just happened can be later than it.
  const isJustNow = now !== null && date.getTime() > now && date.getTime() - now < 60_000
  const relative = now === null ? undefined : format.relativeTime(date, isJustNow ? date.getTime() : now)
  return (
    <time
      dateTime={typeof value === 'string' ? value : date.toISOString()}
      {...hint(now === null ? undefined : intl.dateTime(date, { dateStyle: 'medium', timeStyle: 'medium' }))}
      className={cn('whitespace-nowrap text-sm tabular-nums text-foreground-muted', className)}
    >
      {relative ?? format.dateTime(date)}
    </time>
  )
}

/**
 * The cell of a value that does not exist: a muted `--`, read as `label` or "No value" by screen readers. The narrow
 * list, which has no columns to keep in line, leaves the cell out.
 */
export function DataGridEmpty({ label, className }: { label?: string; className?: string }) {
  const t = useTranslations('sharedUi.dataGrid')
  return (
    <span
      data-compact-empty=''
      aria-label={label ?? t('noValue')}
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
  const hint = useCellHint()
  return (
    <span
      data-tone={tone}
      {...hint(title)}
      className={cn(
        'inline-flex max-w-full min-w-0 items-center gap-2 text-sm',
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

/**
 * Several values on one line: at most `max` of them, then "+n" with the rest in a tooltip, so a long list never
 * stretches the row. Without a `node` of its own a value is a neutral chip.
 */
export function DataGridTags({
  items,
  max = 2,
  className
}: {
  items: readonly { key: string; label: string; node?: ReactNode }[]
  max?: number
  className?: string
}) {
  const t = useTranslations('sharedUi.dataGrid')
  if (items.length === 0) return <DataGridEmpty />
  const shown = items.slice(0, max)
  const rest = items.slice(max).map(item => item.label)
  return (
    <span className={cn('flex min-w-0 items-center gap-1.5', className)}>
      {shown.map(item => (
        <span
          key={item.key}
          className='flex min-w-0 max-w-full'
        >
          {item.node ?? <DataGridTag>{item.label}</DataGridTag>}
        </span>
      ))}
      {rest.length > 0 ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type='button'
              aria-label={t('moreTags', { count: rest.length, tags: rest.join(', ') })}
              className='relative shrink-0 rounded-control border border-surface-border/60 bg-surface-band/65 px-2 py-0.5 text-xs tabular-nums text-foreground-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch:after:absolute touch:after:-inset-x-1 touch:after:-inset-y-3'
            >
              {t('moreCount', { count: rest.length })}
            </button>
          </TooltipTrigger>
          <TooltipContent className='max-h-[min(50dvh,var(--available-height))] max-w-[min(32rem,var(--available-width))] overflow-auto whitespace-pre-line [overflow-wrap:anywhere]'>
            {rest.join('\n')}
          </TooltipContent>
        </Tooltip>
      ) : null}
    </span>
  )
}

/** One chip of a list, which ends in an ellipsis where it does not fit. */
export function DataGridTag({ variant = 'neutral', children }: { variant?: BadgeTone; children: string }) {
  return (
    <Badge
      variant={variant}
      className='min-w-0 max-w-full'
    >
      <span className='truncate'>{children}</span>
    </Badge>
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
  const hint = useCellHint()
  return (
    <span className={cn('inline-flex max-w-full min-w-0 items-center gap-0.5', className)}>
      <span
        {...hint(value === display ? undefined : value)}
        className='truncate font-mono text-xs text-foreground-muted'
      >
        {display}
      </span>
      <span
        data-grid-copy=''
        className='shrink-0'
      >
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
