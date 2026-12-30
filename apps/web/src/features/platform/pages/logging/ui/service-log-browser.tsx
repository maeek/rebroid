'use client'

import { useDeferredValue, useMemo, useRef, useState, type ReactNode } from 'react'
import { IconDownload } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { Hint } from '@/components/ui/hint'
import { Notice } from '@/components/ui/notice'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { StatusDot } from '@/components/ui/status-dot'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { EngineUnavailableNotice } from '@/features/platform/system/engine-unavailable-notice'
import { useFormatters } from '@/lib/use-formatters'
import { containerLogWindowOptions, readContainerLogWindow } from '@/shared/model/platform/container-log-tail'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { downloadText, LogsConsole, LogsToggleButton } from '@/shared/ui/logs/logs-console'
import { SearchField } from '@/shared/ui/search-field'
import {
  filterLogEntries,
  logLevelFilters,
  logServices,
  toConsoleLine,
  type LogEntryFilters,
  type LogLevelFilter,
  type LogEntryView,
  type LogService
} from '../model/log-services'
import { LineLimitField } from './line-limit-field'
import { ServiceLogEntryList } from './service-log-entry-list'
import { logWindowKey, useLogLabels } from './use-log-labels'
import type { ServiceLogsController } from '../model/use-service-logs'

type LogView = 'entries' | 'text'

const logViews = ['entries', 'text'] as const satisfies readonly LogView[]

/** Lines oldest first, as the services wrote them, for copying, saving and the text view. */
const chronological = (entries: readonly LogEntryView[]) => [...entries].reverse()

const downloadName = (collectedAt?: string) =>
  `rebroid-service-logs-${(collectedAt ?? new Date().toISOString()).replace(/[:.]/g, '-')}.log`

const FilterSelect = ({
  label,
  value,
  display,
  onChange,
  className,
  children
}: {
  label: string
  value: string
  display: ReactNode
  onChange: (value: string) => void
  className?: string
  children: ReactNode
}) => (
  <Select
    value={value}
    onValueChange={next => onChange(String(next))}
  >
    <SelectTrigger
      aria-label={label}
      className={className ?? 'h-9 w-full sm:w-fit sm:min-w-36'}
    >
      <SelectValue>{display}</SelectValue>
    </SelectTrigger>
    <SelectContent>{children}</SelectContent>
  </Select>
)

const LoadingRows = () => (
  <ul
    aria-hidden
    className='grid'
  >
    {Array.from({ length: 8 }, (_, index) => (
      <li
        key={index}
        className='flex items-center gap-3 border-b border-surface-border/30 px-4 py-2 last:border-b-0'
      >
        <Skeleton className='h-3.5 w-20' />
        <Skeleton className='h-3.5 w-10' />
        <Skeleton className='h-3.5 w-24 max-sm:hidden' />
        <Skeleton className='h-3.5 flex-1' />
      </li>
    ))}
  </ul>
)

export const ServiceLogBrowser = ({
  controller,
  filters,
  onFiltersChange,
  disabled = false
}: {
  controller: ServiceLogsController
  filters: LogEntryFilters
  onFiltersChange: (filters: LogEntryFilters) => void
  disabled?: boolean
}) => {
  const {
    logs,
    entries,
    failure,
    unavailable,
    pending,
    loading,
    live,
    setLive,
    tail,
    setTail,
    since,
    setSince,
    refresh
  } = controller
  const t = useTranslations('platformLogging')
  const labels = useLogLabels()
  const formatters = useFormatters()
  const logViewOptions = logViews.map(value => ({ value, label: t(`entries.views.${value}`) }))
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const [view, setView] = useState<LogView>('entries')
  // Typing in the search stays responsive while a long log is filtered behind it.
  const appliedFilters = useDeferredValue(filters)
  const visible = useMemo(() => filterLogEntries(entries, appliedFilters), [entries, appliedFilters])
  const listRef = useRef<HTMLDivElement>(null)
  const reference = useMemo(() => new Date(logs?.collectedAt ?? 0), [logs?.collectedAt])
  const unreadable = logs?.sources.filter(source => !source.available) ?? []
  const filtered = filters.service !== 'all' || filters.level !== 'all' || filters.search.trim() !== ''
  const visibleText = useMemo(
    () =>
      view === 'entries'
        ? chronological(visible)
            .map(entry => entry.raw)
            .join('\n')
        : '',
    [view, visible]
  )
  // The text view searches on its own, so only the service and level narrow its lines.
  const { service: textService, level: textLevel } = appliedFilters
  const textLog = useMemo(
    () =>
      view === 'text' && logs
        ? {
            collectedAt: logs.collectedAt,
            entries: chronological(
              filterLogEntries(entries, { service: textService, level: textLevel, search: '' })
            ).map(toConsoleLine)
          }
        : undefined,
    [view, logs, entries, textService, textLevel]
  )

  const toggle = (id: string) =>
    setExpanded(current => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const status = [
    live ? t('entries.live') : t('entries.paused'),
    logs
      ? t('entries.count', {
          visible: formatters.number(visible.length),
          total: formatters.number(entries.length)
        })
      : undefined,
    logs ? t('entries.readAt', { time: formatters.dateTime(logs.collectedAt) }) : undefined
  ]
    .filter(Boolean)
    .join(' · ')

  let body: ReactNode
  if (loading) body = <LoadingRows />
  else if (logs && logs.sources.length === 0)
    body = <p className='px-4 py-6 text-sm text-foreground-muted'>{t('entries.noLogs')}</p>
  else if (logs && visible.length === 0)
    body = (
      <div className='flex flex-wrap items-center justify-between gap-3 px-4 py-6 text-sm text-foreground-muted'>
        <p>{filtered ? t('entries.noMatches') : t('entries.noEntriesInWindow', { window: logWindowKey(since) })}</p>
        {filtered ? (
          <Button
            type='button'
            variant='outline'
            size='sm'
            onClick={() => onFiltersChange({ service: 'all', level: 'all', search: '' })}
          >
            {t('entries.clearFilters')}
          </Button>
        ) : null}
      </div>
    )
  else if (logs)
    body = (
      <ServiceLogEntryList
        label={t('entries.list')}
        entries={visible}
        scrollRef={listRef}
        resetKey={`${appliedFilters.service}|${appliedFilters.level}|${appliedFilters.search}`}
        expanded={expanded}
        reference={reference}
        onToggle={toggle}
      />
    )

  const filterSelects = (selectClassName?: string, lineLimitClassName = 'h-9 w-36 max-sm:flex-1') => (
    <>
      <FilterSelect
        className={selectClassName}
        label={t('entries.serviceFilter')}
        value={filters.service}
        display={filters.service === 'all' ? t('entries.allServices') : labels.service(filters.service)}
        onChange={value => onFiltersChange({ ...filters, service: value as LogService | 'all' })}
      >
        <SelectItem value='all'>{t('entries.allServices')}</SelectItem>
        {logServices.map(info => (
          <SelectItem
            key={info.service}
            value={info.service}
          >
            {labels.service(info.service)}
          </SelectItem>
        ))}
      </FilterSelect>
      <FilterSelect
        className={selectClassName}
        label={t('entries.levelFilter')}
        value={filters.level}
        display={t(`levelFilters.${filters.level}`)}
        onChange={value => onFiltersChange({ ...filters, level: value as LogLevelFilter })}
      >
        {logLevelFilters.map(level => (
          <SelectItem
            key={level}
            value={level}
          >
            {t(`levelFilters.${level}`)}
          </SelectItem>
        ))}
      </FilterSelect>
      <FilterSelect
        className={selectClassName}
        label={t('entries.windowFilter')}
        value={String(since)}
        display={labels.window(since)}
        onChange={value => setSince(readContainerLogWindow(value === 'null' ? null : Number(value)))}
      >
        {containerLogWindowOptions.map(option => (
          <SelectItem
            key={String(option.seconds)}
            value={String(option.seconds)}
          >
            {labels.window(option.seconds)}
          </SelectItem>
        ))}
      </FilterSelect>
      <LineLimitField
        className={lineLimitClassName}
        value={tail}
        disabled={disabled}
        onChange={setTail}
      />
    </>
  )

  const panel =
    view === 'text' ? (
      <LogsConsole
        loading={loading}
        log={textLog}
        emptyMessage={logs && logs.sources.length === 0 ? t('entries.noLogs') : t('entries.noMatches')}
        filters={filterSelects('h-8 w-fit min-w-32', 'h-8 w-32')}
        output={{
          downloadName: downloadName(logs?.collectedAt),
          follow: live,
          // Hugs a short log and scrolls inside once it reaches the bottom of the screen.
          className: 'max-h-[max(20rem,calc(100dvh-16rem))]'
        }}
        statusBar={{ live, status: live ? t('entries.live') : t('entries.paused') }}
      />
    ) : (
      <div className='min-w-0 overflow-hidden rounded-panel bg-surface-editor'>
        <div className='flex min-w-0 flex-wrap items-center gap-2 border-b border-surface-border/45 px-4 py-3'>
          <SearchField
            className='min-w-48 flex-1 max-sm:basis-full'
            value={filters.search}
            placeholder={t('entries.search')}
            ariaLabel={t('entries.search')}
            disabled={disabled}
            onValueChange={search => onFiltersChange({ ...filters, search })}
          />
          {filterSelects()}
        </div>
        <div
          ref={listRef}
          aria-busy={pending || undefined}
          className='max-h-[max(20rem,calc(100dvh-14rem))] min-w-0 overflow-y-auto overscroll-contain'
        >
          {body}
        </div>
        <p className='border-t border-surface-border/45 px-4 py-2 text-xs text-foreground-muted'>{status}</p>
      </div>
    )
  // Under the entries in both views: what is missing from them.
  const unread =
    unreadable.length > 0 ? (
      <Hint
        live
        tone='warning'
        className='px-1'
      >
        {t('entries.unreadable', { names: unreadable.map(source => source.containerName).join(', ') })}
      </Hint>
    ) : null

  return (
    <section
      aria-labelledby='service-log-entries-heading'
      className='grid min-w-0 gap-3'
    >
      <div className='flex min-w-0 flex-wrap items-end justify-between gap-3 px-1'>
        <div className='grid min-w-0 gap-1'>
          <h2
            id='service-log-entries-heading'
            className='text-sm font-medium touch:text-base'
          >
            {t('entries.title')}
          </h2>
          <p className='text-xs leading-5 text-foreground-muted touch:text-sm/5'>{t('entries.description')}</p>
        </div>
        <div className='flex shrink-0 flex-wrap items-center gap-2'>
          <LogsToggleButton
            pressed={live}
            disabled={disabled}
            onClick={() => setLive(!live)}
          >
            <StatusDot
              tone={live ? 'primary' : 'neutral'}
              size='sm'
              pulse={live}
            />
            {live ? t('entries.live') : t('entries.goLive')}
          </LogsToggleButton>
          {view === 'entries' ? (
            <>
              <CopyButton
                iconOnly
                variant='outline'
                label={t('entries.copy')}
                value={visibleText}
                disabled={disabled || visible.length === 0}
              />
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type='button'
                    variant='outline'
                    size='icon-sm'
                    aria-label={t('entries.download')}
                    disabled={disabled || visible.length === 0}
                    onClick={() => downloadText(visibleText, downloadName(logs?.collectedAt))}
                  >
                    <IconDownload />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{t('entries.download')}</TooltipContent>
              </Tooltip>
            </>
          ) : null}
          <PlatformPageRefreshButton
            variant='outline'
            className='size-8'
            label={t('entries.refresh')}
            disabled={disabled}
            isRefreshing={pending}
            refreshResult={{ version: logs, succeeded: !failure && !unavailable }}
            onRefresh={refresh}
          />
          <SegmentedControl
            aria-label={t('entries.viewLabel')}
            size='sm'
            value={view}
            options={logViewOptions}
            onValueChange={setView}
          />
        </div>
      </div>

      {failure ? (
        <Notice
          tone='warning'
          title={t('entries.readFailed')}
          description={logs ? t('entries.readFailedWithEntries') : t('entries.readFailedRetry')}
          requestId={failure.requestId}
        />
      ) : null}
      {unavailable ? (
        <EngineUnavailableNotice
          reason={unavailable}
          missing={logs ? 'olderLogs' : 'logs'}
        />
      ) : null}

      {unavailable && !logs ? null : panel}
      {unread}
    </section>
  )
}
