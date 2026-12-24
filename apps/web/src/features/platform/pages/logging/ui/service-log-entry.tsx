'use client'

import type { ReactNode, Ref } from 'react'
import { IconChevronRight } from '@tabler/icons-react'
import Link from 'next/link'
import { useFormatter, useLocale, useTranslations } from 'next-intl'
import { CopyButton } from '@/components/ui/copy-button'
import { cn } from '@/lib/utils'
import { containerResourceHref } from '@/shared/model/container-resource-href'
import { localDockerHostId } from '@/shared/model/platform/docker-host'
import { JsonViewer } from '@/shared/ui/json-viewer'
import { formatLogTime } from '@/shared/ui/logs/log-lines'
import { formatLogFields, type LogSeverity } from '@/shared/ui/logs/structured-log-line'
import { useLogLabels } from './use-log-labels'
import type { LogEntryView } from '../model/log-services'

const severityClassName: Record<LogSeverity, string> = {
  trace: 'text-foreground-muted',
  debug: 'text-foreground-muted',
  info: 'text-info',
  warn: 'text-warning',
  error: 'font-medium text-danger',
  fatal: 'font-medium text-danger'
}

const severityLabel = (severity: LogSeverity | null) => (severity ? severity.toUpperCase() : '—')

const useServiceLabel = () => {
  const t = useTranslations('platformLogging.entry')
  const labels = useLogLabels()
  return (entry: LogEntryView) =>
    entry.service ? labels.service(entry.service) : (entry.source?.containerName ?? t('unknownService'))
}

const useFullTime = () => {
  const t = useTranslations('platformLogging.entry')
  const format = useFormatter()
  return (time: string | null) => {
    if (!time) return t('notRecorded')
    const date = new Date(time)
    if (Number.isNaN(date.getTime())) return time
    return format.dateTime(date, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      fractionalSecondDigits: 3
    })
  }
}

const DetailRow = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className='grid min-w-0 gap-0.5 sm:grid-cols-[8rem_minmax(0,1fr)] sm:gap-3'>
    <dt className='text-foreground-muted'>{label}</dt>
    <dd className='min-w-0 [overflow-wrap:anywhere]'>{children}</dd>
  </div>
)

const LogEntryDetails = ({ entry, id }: { entry: LogEntryView; id: string }) => {
  const t = useTranslations('platformLogging.entry')
  const serviceLabel = useServiceLabel()
  const fullTime = useFullTime()
  const hasFields = Object.keys(entry.fields).length > 0
  return (
    <div
      id={id}
      className='grid min-w-0 gap-4 border-t border-surface-border/30 bg-surface-band/35 px-4 py-4 text-sm sm:pl-10'
    >
      <dl className='grid min-w-0 gap-2'>
        <DetailRow label={t('time')}>
          <time dateTime={entry.time ?? undefined}>{fullTime(entry.time)}</time>
        </DetailRow>
        <DetailRow label={t('level')}>
          <span className={cn(entry.severity && severityClassName[entry.severity])}>
            {entry.severity ? severityLabel(entry.severity) : t('notStructured')}
          </span>
        </DetailRow>
        <DetailRow label={t('service')}>{serviceLabel(entry)}</DetailRow>
        {entry.source ? (
          <DetailRow label={t('container')}>
            <Link
              href={containerResourceHref({ hostId: localDockerHostId, id: entry.source.containerId })}
              className='text-primary underline-offset-4 hover:underline'
            >
              {entry.source.containerName}
            </Link>
            <span className='text-foreground-muted'>{` · ${entry.stream ?? ''}`}</span>
          </DetailRow>
        ) : null}
        <DetailRow label={t('message')}>
          <span className='font-mono text-xs/5 whitespace-pre-wrap'>{entry.message || '—'}</span>
        </DetailRow>
      </dl>
      {hasFields ? (
        <JsonViewer
          title={t('fields')}
          value={entry.fields}
        />
      ) : null}
      <div className='flex flex-wrap items-center gap-2'>
        <CopyButton
          value={entry.raw}
          label={t('copyLine')}
          variant='outline'
          size='sm'
        />
      </div>
    </div>
  )
}

export const ServiceLogEntryRow = ({
  ref,
  index,
  total,
  entry,
  expanded,
  reference,
  onToggle
}: {
  /** Measures the row for the list's virtual scrolling. */
  ref?: Ref<HTMLLIElement>
  /** Position in the whole filtered list, since only rows in view are drawn. */
  index: number
  total: number
  entry: LogEntryView
  expanded: boolean
  /** The day times are shown relative to: earlier days add their date. */
  reference: Date
  onToggle: (id: string) => void
}) => {
  const locale = useLocale()
  const serviceLabel = useServiceLabel()
  const detailsId = `log-entry-${entry.id.replace(/[^a-z0-9_-]/gi, '_')}`
  const fields = formatLogFields(entry.fields)
  return (
    <li
      ref={ref}
      data-index={index}
      aria-posinset={index + 1}
      aria-setsize={total}
      className={cn('min-w-0 border-b border-surface-border/30', index === total - 1 && 'border-b-0')}
    >
      <button
        type='button'
        aria-expanded={expanded}
        aria-controls={expanded ? detailsId : undefined}
        onClick={() => onToggle(entry.id)}
        className={cn(
          'grid w-full min-w-0 cursor-pointer grid-cols-[auto_auto_3.25rem_minmax(0,1fr)] items-baseline gap-x-3 gap-y-0.5 px-4 py-1.5 text-left font-mono text-xs/5 transition-colors hover:bg-surface-band/50 focus-visible:bg-surface-band/50 focus-visible:outline-none sm:grid-cols-[auto_auto_3.25rem_8.5rem_minmax(0,1fr)] touch:py-2.5',
          expanded && 'bg-surface-band/35'
        )}
      >
        <IconChevronRight
          aria-hidden
          className={cn(
            'size-3.5 self-center text-foreground-muted transition-transform duration-150 motion-reduce:transition-none',
            expanded && 'rotate-90'
          )}
        />
        <time
          dateTime={entry.time ?? undefined}
          className='whitespace-nowrap text-foreground-muted tabular-nums'
        >
          {entry.time ? formatLogTime(entry.time, reference, locale) : '—'}
        </time>
        <span className={cn('whitespace-nowrap', entry.severity && severityClassName[entry.severity])}>
          {severityLabel(entry.severity)}
        </span>
        <span className='truncate text-foreground-muted max-sm:hidden'>{serviceLabel(entry)}</span>
        <span className='min-w-0 truncate max-sm:col-span-3 max-sm:col-start-2'>
          <span className='text-foreground'>{entry.message || '—'}</span>
          {fields ? <span className='text-foreground-muted'>{`  ${fields}`}</span> : null}
          <span className='text-foreground-muted sm:hidden'>{` · ${serviceLabel(entry)}`}</span>
        </span>
      </button>
      {expanded ? (
        <LogEntryDetails
          entry={entry}
          id={detailsId}
        />
      ) : null}
    </li>
  )
}
