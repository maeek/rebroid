'use client'

import { useDeferredValue, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { IconArrowDown, IconChevronDown, IconChevronUp, IconDownload, IconSearch } from '@tabler/icons-react'
import { useVirtualizer, type VirtualItem } from '@tanstack/react-virtual'
import { useLocale, useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useFollowOutput } from '@/hooks/use-follow-output'
import { useFormatters } from '@/lib/use-formatters'
import { cn } from '@/lib/utils'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import {
  formatLogTime,
  lineToText,
  toConsoleLines,
  type ConsoleLine,
  type LogStream,
  type LogsConsoleLine
} from './log-lines'
import { findLogMatches, highlightLine, maxLogMatches, type LogMatch } from './log-search'
import type { RefreshResult } from '@/hooks/use-refresh-confirmation'

type LogsConsoleEntry = {
  collectedAt: string
  /** Raw text; split into lines here. */
  output?: string
  /** Lines that already carry their stream and timestamp. Takes precedence over `output`. */
  entries?: LogsConsoleLine[]
}

const IconToolButton = ({
  label,
  disabled,
  onClick,
  className,
  variant = 'ghost',
  children
}: {
  label: string
  disabled?: boolean
  onClick: () => void
  className?: string
  variant?: 'ghost' | 'outline'
  children: ReactNode
}) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <Button
        type='button'
        variant={variant}
        size='icon-sm'
        aria-label={label}
        disabled={disabled}
        className={className}
        onClick={onClick}
      >
        {children}
      </Button>
    </TooltipTrigger>
    <TooltipContent>{label}</TooltipContent>
  </Tooltip>
)

/** A pressed-state button for view options, tinted while on. */
export const LogsToggleButton = ({
  pressed,
  onClick,
  tone = 'primary',
  disabled,
  children
}: {
  pressed: boolean
  onClick: () => void
  tone?: 'primary' | 'danger'
  disabled?: boolean
  children: ReactNode
}) => (
  <Button
    type='button'
    variant='outline'
    size='sm'
    aria-pressed={pressed}
    disabled={disabled}
    onClick={onClick}
    className={cn(
      'tabular-nums',
      tone === 'primary' && 'aria-pressed:border-primary/40 aria-pressed:bg-primary/10 aria-pressed:text-primary',
      tone === 'danger' && 'aria-pressed:border-danger/40 aria-pressed:bg-danger/10 aria-pressed:text-danger'
    )}
  >
    {children}
  </Button>
)

export const downloadText = (text: string, fileName: string) => {
  if (typeof URL.createObjectURL !== 'function') return
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

const allSources = 'all'

/** The services structured lines name, with their line counts, in order of first appearance. */
const countSources = (lines: ConsoleLine[]) => {
  const counts = new Map<string, number>()
  for (const line of lines) if (line.source) counts.set(line.source, (counts.get(line.source) ?? 0) + 1)
  return [...counts]
}

/** Shows one service's lines when a log mixes several, such as the app container's. */
const SourceFilter = ({
  sources,
  value,
  total,
  onChange
}: {
  sources: [string, number][]
  value: string
  total: number
  onChange: (value: string) => void
}) => {
  const t = useTranslations('sharedUi.logs')
  const format = useFormatters()
  return (
    <Select
      value={value}
      onValueChange={next => onChange(String(next ?? allSources))}
    >
      <SelectTrigger
        aria-label={t('source')}
        className='h-8 w-fit min-w-36'
      >
        <SelectValue>{value === allSources ? t('allSources') : value}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={allSources}>{t('allSourcesCount', { count: format.number(total) })}</SelectItem>
        {sources.map(([source, count]) => (
          <SelectItem
            key={source}
            value={source}
          >
            {t('sourceCount', { source, count: format.number(count) })}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/** Logs longer than this draw only the lines in view; shorter ones stay whole for the browser's own find. */
const virtualizeFromLines = 300
/** One unwrapped line: 1.3125rem. */
const estimatedLineHeight = 21

const lineGrid = (lineNumbers: boolean, timestamps: boolean) => {
  if (lineNumbers && timestamps) return 'grid-cols-[3.25rem_auto_minmax(0,1fr)]'
  if (lineNumbers) return 'grid-cols-[3.25rem_minmax(0,1fr)]'
  if (timestamps) return 'grid-cols-[auto_minmax(0,1fr)]'
  return 'grid-cols-[minmax(0,1fr)]'
}

/** The Refresh button and its confirmation. */
export type LogsConsoleRefresh = {
  refreshing?: boolean
  onRefresh?: () => void
  disabled?: boolean
  /** Enables the success confirmation after a refresh the user requested. */
  result?: RefreshResult
}

/** How the log output is shown and saved. */
export type LogsConsoleOutput = {
  label?: string
  className?: string
  defaultWrap?: boolean
  follow?: boolean
  lineNumbers?: boolean
  /** File name for the Download button. */
  downloadName?: string
}

/** The status bar under the output. */
export type LogsConsoleStatusBar = {
  /** Marks the output as updating on its own, with a live dot in the status bar. */
  live?: boolean
  /** Text before the line count in the status bar, such as how often it updates. */
  status?: ReactNode
  /** Text at the end of the status bar. Defaults to when the log was collected. */
  detail?: ReactNode
  showCollectedAt?: boolean
  collectedAtPrefix?: string
  formatCollectedAt?: (value: string) => string
}

export const LogsConsole = ({
  loading = false,
  controls,
  filters,
  log,
  emptyMessage,
  className,
  refresh = {},
  output = {},
  statusBar = {}
}: {
  loading?: boolean
  /** Controls at the start of the toolbar, such as Follow. */
  controls?: ReactNode
  /** Controls after the search, such as a time window or line count. */
  filters?: ReactNode
  log?: LogsConsoleEntry
  emptyMessage: string
  className?: string
  refresh?: LogsConsoleRefresh
  output?: LogsConsoleOutput
  statusBar?: LogsConsoleStatusBar
}) => {
  // The line virtualizer changes its answers without changing identity, so this renders without memoization.
  'use no memo'
  const t = useTranslations('sharedUi.logs')
  const locale = useLocale()
  const format = useFormatters()
  const {
    refreshing: isRefreshing = false,
    onRefresh,
    disabled: refreshDisabled = false,
    result: refreshResult
  } = refresh
  const {
    label: outputLabel = t('output'),
    className: outputClassName,
    follow: followOutput = false,
    lineNumbers = true,
    downloadName = 'logs.txt'
  } = output
  const { live = false, status, detail, showCollectedAt = true, collectedAtPrefix, formatCollectedAt } = statusBar
  const lines = useMemo(() => toConsoleLines(log), [log])
  const hasStreams = Boolean(log?.entries?.length)
  const hasTimestamps = useMemo(() => lines.some(line => line.timestamp), [lines])
  const [hiddenStreams, setHiddenStreams] = useState<ReadonlySet<LogStream>>(() => new Set())
  const [selectedSource, setSelectedSource] = useState(allSources)
  const [showTimestamps, setShowTimestamps] = useState(true)
  const [wrap, setWrap] = useState(output.defaultWrap ?? false)
  const sources = useMemo(() => countSources(lines), [lines])
  // A source that left the log tail stops filtering rather than hiding everything.
  const source = sources.some(([name]) => name === selectedSource) ? selectedSource : allSources
  const visible = useMemo(
    () =>
      hiddenStreams.size || source !== allSources
        ? lines.filter(
            line =>
              (!line.stream || !hiddenStreams.has(line.stream)) && (source === allSources || line.source === source)
          )
        : lines,
    [lines, hiddenStreams, source]
  )
  const streamCounts = useMemo(() => {
    const counts = { stdout: 0, stderr: 0 }
    for (const line of lines) if (line.stream) counts[line.stream] += 1
    return counts
  }, [lines])
  const timestamps = hasTimestamps && showTimestamps
  const visibleText = useMemo(() => visible.map(line => lineToText(line, timestamps)).join('\n'), [visible, timestamps])
  const collectedAt = useMemo(() => new Date(log?.collectedAt ?? 0), [log?.collectedAt])

  const { outputRef, onScroll, isAtBottom, scrollToLatest, keepFollowing } = useFollowOutput<HTMLPreElement>(
    visible,
    followOutput
  )
  const virtualized = !loading && visible.length > virtualizeFromLines
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer<HTMLPreElement, HTMLSpanElement>({
    count: visible.length,
    enabled: virtualized,
    estimateSize: () => estimatedLineHeight,
    getItemKey: index => visible[index]?.number ?? index,
    getScrollElement: () => outputRef.current,
    initialRect: { width: 0, height: 480 },
    overscan: 20,
    useFlushSync: false
  })
  // Measured lines change the virtual height after the first scroll to the end, so follow it again.
  const virtualHeight = virtualized ? virtualizer.getTotalSize() : 0
  useEffect(() => {
    if (virtualHeight) keepFollowing()
  }, [virtualHeight, keepFollowing])
  const [query, setQuery] = useState('')
  const search = useDeferredValue(query.trim())
  const segments = useMemo(() => visible.map(line => line.segments), [visible])
  const matches = useMemo(() => findLogMatches(segments, search), [segments, search])
  const [selected, setSelected] = useState(0)
  const current = matches.length ? Math.min(selected, matches.length - 1) : -1
  const currentLine = current >= 0 ? matches[current].line : -1
  const currentMark = useRef<HTMLElement | null>(null)
  const [jump, setJump] = useState(0)
  const handledJump = useRef(0)

  const matchesByLine = useMemo(() => {
    const byLine = new Map<number, (LogMatch & { index: number })[]>()
    matches.forEach((match, index) => byLine.set(match.line, [...(byLine.get(match.line) ?? []), { ...match, index }]))
    return byLine
  }, [matches])

  // Bring the selected match into view inside the output only, never by scrolling the page. A live
  // update that moves the match does not scroll; only choosing a match does.
  useEffect(() => {
    if (jump === handledJump.current || currentLine < 0) return
    handledJump.current = jump
    if (virtualized) {
      virtualizer.scrollToIndex(currentLine, { align: 'center' })
      return
    }
    const mark = currentMark.current
    const container = outputRef.current
    if (!mark || !container) return
    const top = mark.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop
    container.scrollTop = Math.max(0, top - container.clientHeight / 2)
  }, [currentLine, jump, outputRef, virtualized, virtualizer])

  const step = (direction: 1 | -1) => {
    if (!matches.length) return
    setSelected((current + direction + matches.length) % matches.length)
    setJump(value => value + 1)
  }

  const onSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      step(event.shiftKey ? -1 : 1)
    } else if (event.key === 'Escape' && query) {
      event.preventDefault()
      setQuery('')
    }
  }

  const toggleStream = (stream: LogStream) =>
    setHiddenStreams(previous => {
      const next = new Set(previous)
      if (next.has(stream)) next.delete(stream)
      else next.add(stream)
      return next
    })

  const hasText = visible.length > 0
  const matchLabel = matches.length >= maxLogMatches ? `${maxLogMatches}+` : String(matches.length)
  const lineSummary =
    visible.length === lines.length
      ? t('lines', { count: lines.length })
      : t('visibleLines', { visible: format.number(visible.length), count: lines.length })
  let endDetail = detail
  if (endDetail === undefined && log?.collectedAt && showCollectedAt) {
    const collected = formatCollectedAt ? formatCollectedAt(log.collectedAt) : format.dateTime(log.collectedAt)
    endDetail = collectedAtPrefix ? `${collectedAtPrefix} ${collected}` : t('collectedAt', { time: collected })
  }

  const renderLine = (line: ConsoleLine, index: number, item?: VirtualItem) => {
    const lineMatches = matchesByLine.get(index) ?? []
    const pieces = highlightLine(
      line.segments,
      lineMatches.map(match => ({ start: match.start, end: match.end, current: match.index === current }))
    )
    const stderr = line.stream === 'stderr'
    const failed = line.severity === 'error' || line.severity === 'fatal'
    return (
      <span
        key={line.number}
        ref={item ? virtualizer.measureElement : undefined}
        data-index={item?.index}
        data-stream={line.stream}
        data-severity={line.severity}
        data-line={lineNumbers ? line.number : undefined}
        className={cn(
          'grid min-h-[1.3125rem] gap-x-3 px-4',
          // Numbers come from an attribute so they stay out of copied text and the accessible name.
          lineNumbers &&
            'before:text-right before:text-terminal-subtle before:tabular-nums before:select-none before:content-[attr(data-line)]',
          lineGrid(lineNumbers, timestamps),
          wrap ? 'w-full' : 'w-max min-w-full',
          (stderr || failed) && 'bg-terminal-danger-row'
        )}
      >
        {timestamps ? (
          <span
            title={line.timestamp ?? undefined}
            className='text-terminal-muted/80 tabular-nums select-none'
          >
            {line.timestamp ? formatLogTime(line.timestamp, collectedAt, locale) : ''}
          </span>
        ) : null}
        <span className={cn('min-w-0', stderr && 'text-terminal-danger')}>
          {pieces.map((piece, pieceIndex) => {
            if (piece.match) {
              return (
                <mark
                  key={pieceIndex}
                  ref={piece.match === 'current' ? element => void (currentMark.current = element) : undefined}
                  data-current={piece.match === 'current' || undefined}
                  style={piece.style}
                  className='rounded-[3px] bg-terminal-match px-px text-terminal-match-foreground data-current:bg-terminal-match-current data-current:text-terminal-match-current-foreground'
                >
                  {piece.content}
                </mark>
              )
            }
            if (piece.style) {
              return (
                <span
                  key={pieceIndex}
                  style={piece.style}
                >
                  {piece.content}
                </span>
              )
            }
            return piece.content
          })}
        </span>
      </span>
    )
  }

  return (
    <div className={cn('flex min-h-0 min-w-0 flex-col gap-3', className)}>
      <div
        role='toolbar'
        aria-label={t('controls')}
        className='flex flex-wrap items-center gap-2 rounded-panel bg-surface-panel p-2'
      >
        {controls}
        <div className='flex h-8 min-w-0 flex-[1_1_16rem] items-center gap-1 rounded-control border border-control-border bg-background pr-0.5 pl-2.5 focus-within:border-primary/50 sm:max-w-96'>
          <IconSearch
            aria-hidden
            className='size-3.5 shrink-0 text-foreground-muted'
          />
          <input
            type='search'
            aria-label={t('search')}
            placeholder={t('searchPlaceholder')}
            value={query}
            disabled={loading}
            onChange={event => {
              setQuery(event.target.value)
              setSelected(0)
              setJump(value => value + 1)
            }}
            onKeyDown={onSearchKeyDown}
            className='h-full min-w-0 flex-1 bg-transparent font-mono text-sm outline-none placeholder:font-sans placeholder:text-foreground-muted'
          />
          {search ? (
            <span
              aria-live='polite'
              className='shrink-0 px-1 text-xs whitespace-nowrap text-foreground-muted tabular-nums'
            >
              {matches.length ? t('matchPosition', { current: current + 1, total: matchLabel }) : t('noMatches')}
            </span>
          ) : null}
          <IconToolButton
            label={t('previousMatch')}
            disabled={!matches.length}
            className='size-7'
            onClick={() => step(-1)}
          >
            <IconChevronUp
              aria-hidden
              className='size-4'
            />
          </IconToolButton>
          <IconToolButton
            label={t('nextMatch')}
            disabled={!matches.length}
            className='size-7'
            onClick={() => step(1)}
          >
            <IconChevronDown
              aria-hidden
              className='size-4'
            />
          </IconToolButton>
        </div>
        {hasStreams ? (
          <div
            role='group'
            aria-label={t('streams')}
            className='flex gap-1'
          >
            <LogsToggleButton
              pressed={!hiddenStreams.has('stdout')}
              onClick={() => toggleStream('stdout')}
            >
              {t('stdout', { count: format.number(streamCounts.stdout) })}
            </LogsToggleButton>
            <LogsToggleButton
              tone='danger'
              pressed={!hiddenStreams.has('stderr')}
              onClick={() => toggleStream('stderr')}
            >
              {t('stderr', { count: format.number(streamCounts.stderr) })}
            </LogsToggleButton>
          </div>
        ) : null}
        {sources.length > 1 ? (
          <SourceFilter
            sources={sources}
            value={source}
            total={lines.length}
            onChange={setSelectedSource}
          />
        ) : null}
        <span
          aria-hidden
          className='flex-1 max-md:hidden'
        />
        {filters}
        {hasTimestamps ? (
          <LogsToggleButton
            pressed={showTimestamps}
            onClick={() => setShowTimestamps(value => !value)}
          >
            {t('timestamps')}
          </LogsToggleButton>
        ) : null}
        <LogsToggleButton
          pressed={wrap}
          onClick={() => setWrap(value => !value)}
        >
          {t('wrap')}
        </LogsToggleButton>
        <CopyButton
          iconOnly
          variant='outline'
          value={visibleText}
          disabled={loading || !hasText}
        />
        <IconToolButton
          label={t('download')}
          disabled={loading || !hasText}
          variant='outline'
          onClick={() => downloadText(visibleText, downloadName)}
        >
          <IconDownload
            aria-hidden
            className='size-4'
          />
        </IconToolButton>
        {onRefresh ? (
          <PlatformPageRefreshButton
            label={t('refresh')}
            size='icon-sm'
            variant='outline'
            disabled={loading || refreshDisabled}
            isRefreshing={isRefreshing}
            refreshResult={refreshResult}
            onRefresh={onRefresh}
          />
        ) : null}
      </div>
      <div className='relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-panel bg-terminal text-terminal-foreground'>
        <pre
          ref={outputRef}
          onScroll={onScroll}
          aria-label={outputLabel}
          tabIndex={loading ? undefined : 0}
          className={cn(
            'min-h-0 flex-auto overflow-auto py-2.5 font-mono text-code outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset',
            outputClassName,
            wrap ? 'whitespace-pre-wrap [overflow-wrap:anywhere]' : 'whitespace-pre'
          )}
        >
          {loading ? (
            <span className='flex flex-col gap-2 px-4 py-1'>
              <Skeleton
                as='span'
                className='block h-3.5 w-96 max-w-full bg-terminal-control'
              />
              <Skeleton
                as='span'
                className='block h-3.5 w-72 max-w-full bg-terminal-control'
              />
            </span>
          ) : null}
          {!loading && hasText && virtualized ? (
            <span
              className='relative block'
              style={{ height: virtualizer.getTotalSize() }}
            >
              <span
                className={cn('absolute top-0 left-0 block', wrap ? 'w-full' : 'w-max min-w-full')}
                style={{ transform: `translateY(${virtualizer.getVirtualItems()[0]?.start ?? 0}px)` }}
              >
                {virtualizer.getVirtualItems().map(item => renderLine(visible[item.index], item.index, item))}
              </span>
            </span>
          ) : null}
          {!loading && hasText && !virtualized ? visible.map((line, index) => renderLine(line, index)) : null}
          {!loading && !hasText ? (
            <span className='block px-4 py-1 whitespace-normal text-terminal-muted'>
              {lines.length ? t('allHidden') : emptyMessage}
            </span>
          ) : null}
        </pre>
        {!loading && !isAtBottom ? (
          <div className='pointer-events-none absolute inset-x-0 bottom-12 flex justify-center'>
            <Button
              size='sm'
              variant='secondary'
              className='pointer-events-auto shadow-panel'
              onClick={() => {
                scrollToLatest()
                outputRef.current?.focus({ preventScroll: true })
              }}
            >
              <IconArrowDown
                aria-hidden
                className='size-4'
              />{' '}
              {t('latest')}
            </Button>
          </div>
        ) : null}
        {log || status || endDetail ? (
          <div className='flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-terminal-border bg-terminal-bar px-4 py-2 text-xs text-terminal-muted'>
            <span className='flex flex-wrap items-center gap-x-2'>
              {live ? (
                <span
                  aria-hidden
                  className='size-1.5 rounded-full bg-terminal-prompt motion-safe:animate-pulse'
                />
              ) : null}
              {status ? <span>{status}</span> : null}
              {status && log ? <span aria-hidden>{'·'}</span> : null}
              {log ? <span className='tabular-nums'>{lineSummary}</span> : null}
            </span>
            {endDetail ? <span className='tabular-nums'>{endDetail}</span> : null}
          </div>
        ) : null}
      </div>
    </div>
  )
}
