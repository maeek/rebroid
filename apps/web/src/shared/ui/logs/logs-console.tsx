'use client'

import { ReactNode, useDeferredValue, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import {
  IconArrowDown,
  IconChevronDown,
  IconChevronUp,
  IconDownload,
  IconRefresh,
  IconSearch,
  IconTextWrap
} from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { Input } from '@/components/ui/input'
import { MutationButton } from '@/components/ui/mutation-button'
import { Skeleton } from '@/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useFollowOutput } from '@/hooks/use-follow-output'
import { useRefreshConfirmation, type RefreshResult } from '@/hooks/use-refresh-confirmation'
import { formatDateLocale } from '@/lib/format'
import { cn } from '@/lib/utils'
import { StateIllustration } from '@/shared/ui/state-illustration'
import { parseLogOutput } from './ansi-log-output'
import { findLogMatches, highlightLine, maxLogMatches, type LogMatch } from './log-search'

type LogsConsoleEntry = {
  collectedAt: string
  output: string
}

const IconToolButton = ({
  label,
  pressed,
  disabled,
  onClick,
  children
}: {
  label: string
  pressed?: boolean
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <Button
        type='button'
        variant='ghost'
        size='icon-md'
        aria-label={label}
        aria-pressed={pressed}
        disabled={disabled}
        className='aria-pressed:bg-control-border aria-pressed:text-foreground'
        onClick={onClick}
      >
        {children}
      </Button>
    </TooltipTrigger>
    <TooltipContent>{label}</TooltipContent>
  </Tooltip>
)

const downloadText = (text: string, fileName: string) => {
  if (typeof URL.createObjectURL !== 'function') return
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

const lineCount = (count: number) => `${count.toLocaleString()} ${count === 1 ? 'line' : 'lines'}`

export const LogsConsole = ({
  loading = false,
  controls,
  log,
  isRefreshing = false,
  onRefresh,
  refreshDisabled = false,
  refreshResult,
  emptyMessage,
  collectedAtPrefix = 'Collected',
  formatCollectedAt,
  className,
  outputClassName,
  followOutput = false,
  outputLabel = 'Log output',
  showCollectedAt = true,
  downloadName = 'logs.txt',
  lineNumbers = true,
  status
}: {
  loading?: boolean
  controls?: ReactNode
  log?: LogsConsoleEntry
  isRefreshing?: boolean
  onRefresh?: () => void
  refreshDisabled?: boolean
  /** Enables the success confirmation after a refresh the user requested. */
  refreshResult?: RefreshResult
  emptyMessage: string
  collectedAtPrefix?: string
  formatCollectedAt?: (value: string) => string
  className?: string
  outputClassName?: string
  followOutput?: boolean
  outputLabel?: string
  showCollectedAt?: boolean
  /** File name for the Download button. */
  downloadName?: string
  lineNumbers?: boolean
  /** Extra text for the status bar, such as how the tail is limited. */
  status?: ReactNode
}) => {
  const output = log?.output || ''
  const parsed = useMemo(() => parseLogOutput(output), [output])
  const { outputRef, onScroll, isAtBottom, scrollToLatest } = useFollowOutput<HTMLPreElement>(output, followOutput)
  const refreshConfirmation = useRefreshConfirmation(isRefreshing, refreshResult)
  const [wrap, setWrap] = useState(false)
  const [query, setQuery] = useState('')
  const search = useDeferredValue(query.trim())
  const matches = useMemo(() => findLogMatches(parsed.lines, search), [parsed.lines, search])
  const [selected, setSelected] = useState(0)
  const current = matches.length ? Math.min(selected, matches.length - 1) : -1
  const currentMark = useRef<HTMLElement | null>(null)
  const [jump, setJump] = useState(0)

  const matchesByLine = useMemo(() => {
    const byLine = new Map<number, (LogMatch & { index: number })[]>()
    matches.forEach((match, index) => byLine.set(match.line, [...(byLine.get(match.line) ?? []), { ...match, index }]))
    return byLine
  }, [matches])

  // Bring the selected match into view inside the output only, never by scrolling the page.
  useEffect(() => {
    const mark = currentMark.current
    const container = outputRef.current
    if (!mark || !container || jump === 0) return
    const top = mark.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop
    container.scrollTop = Math.max(0, top - container.clientHeight / 2)
  }, [jump, outputRef])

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

  const hasText = Boolean(parsed.text)
  const matchLabel = matches.length >= maxLogMatches ? `${maxLogMatches}+` : String(matches.length)

  return (
    <div className={cn('grid min-h-0 min-w-0 grid-rows-[auto_minmax(0,1fr)_auto] gap-3', className)}>
      <div className='flex flex-wrap items-end justify-between gap-2'>
        {controls ? <div className='min-w-0 flex-1'>{controls}</div> : null}
        <div className='ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1 max-sm:w-full max-sm:justify-between'>
          <div className='relative min-w-0 max-sm:flex-1'>
            <IconSearch
              aria-hidden
              className='pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-foreground-muted'
            />
            <Input
              type='search'
              aria-label='Search logs'
              placeholder='Search'
              value={query}
              disabled={loading}
              onChange={event => {
                setQuery(event.target.value)
                setSelected(0)
                setJump(value => value + 1)
              }}
              onKeyDown={onSearchKeyDown}
              className={cn('w-56 pl-9 max-sm:w-full', search && 'pr-16')}
            />
            {search ? (
              <span
                aria-live='polite'
                className='pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-foreground-muted tabular-nums'
              >
                {matches.length ? `${current + 1}/${matchLabel}` : 'No matches'}
              </span>
            ) : null}
          </div>
          <IconToolButton
            label='Previous match'
            disabled={!matches.length}
            onClick={() => step(-1)}
          >
            <IconChevronUp
              aria-hidden
              className='size-4'
            />
          </IconToolButton>
          <IconToolButton
            label='Next match'
            disabled={!matches.length}
            onClick={() => step(1)}
          >
            <IconChevronDown
              aria-hidden
              className='size-4'
            />
          </IconToolButton>
          <IconToolButton
            label='Wrap lines'
            pressed={wrap}
            onClick={() => setWrap(value => !value)}
          >
            <IconTextWrap
              aria-hidden
              className='size-4'
            />
          </IconToolButton>
          <IconToolButton
            label='Download'
            disabled={loading || !hasText}
            onClick={() => downloadText(parsed.text, downloadName)}
          >
            <IconDownload
              aria-hidden
              className='size-4'
            />
          </IconToolButton>
          <CopyButton
            size='md'
            variant='ghost'
            value={parsed.text}
            disabled={loading || !hasText}
          />
          {onRefresh ? (
            <MutationButton
              type='button'
              variant='ghost'
              disabled={loading || refreshDisabled}
              pending={isRefreshing}
              pendingLabel='Refresh'
              success={refreshResult ? refreshConfirmation.confirmed : undefined}
              successLabel='Updated'
              onClick={() => {
                refreshConfirmation.begin()
                onRefresh()
              }}
            >
              <IconRefresh
                aria-hidden
                className='size-4'
              />
              Refresh
            </MutationButton>
          ) : null}
        </div>
      </div>
      <div className='relative grid min-h-0 min-w-0'>
        <pre
          ref={outputRef}
          onScroll={onScroll}
          aria-label={outputLabel}
          tabIndex={loading ? undefined : 0}
          className={cn(
            'relative min-h-0 overflow-auto transform-gpu rounded-control border border-surface-border/45 bg-surface-band/55 py-3 font-mono text-xs leading-5 text-foreground-muted [counter-reset:log-line] supports-[backdrop-filter]:bg-background/34',
            lineNumbers && hasText ? 'pr-4' : 'px-4',
            outputClassName,
            wrap ? 'whitespace-pre-wrap [overflow-wrap:anywhere]' : 'whitespace-pre'
          )}
        >
          {loading ? (
            <Skeleton
              as='span'
              className='block h-4 w-96 max-w-full'
            />
          ) : null}
          {!loading && hasText
            ? parsed.lines.map((line, index) => {
                const lineMatches = matchesByLine.get(index) ?? []
                const pieces = highlightLine(
                  line,
                  lineMatches.map(match => ({ start: match.start, end: match.end, current: match.index === current }))
                )
                return (
                  <span
                    key={index}
                    className={cn(
                      'block min-h-5 [counter-increment:log-line]',
                      lineNumbers &&
                        'grid grid-cols-[3.5rem_minmax(0,1fr)] before:pr-3 before:text-right before:text-foreground-subtle before:select-none before:content-[counter(log-line)]',
                      wrap ? 'w-full' : 'w-max min-w-full',
                      lineMatches.length > 0 && 'bg-warning/5'
                    )}
                  >
                    <span className='min-w-0'>
                      {pieces.map((piece, pieceIndex) =>
                        piece.match ? (
                          <mark
                            key={pieceIndex}
                            ref={
                              piece.match === 'current' ? element => void (currentMark.current = element) : undefined
                            }
                            data-current={piece.match === 'current' || undefined}
                            style={piece.style}
                            className='rounded-[2px] bg-warning/30 text-inherit data-current:bg-warning data-current:text-warning-foreground'
                          >
                            {piece.content}
                          </mark>
                        ) : piece.style ? (
                          <span
                            key={pieceIndex}
                            style={piece.style}
                          >
                            {piece.content}
                          </span>
                        ) : (
                          piece.content
                        )
                      )}
                    </span>
                  </span>
                )
              })
            : null}
          {!loading && !hasText ? (
            <span className='flex items-center gap-2 px-4 whitespace-normal'>
              <StateIllustration
                kind='activity'
                size='inline'
                align='start'
              />
              {emptyMessage}
            </span>
          ) : null}
        </pre>
        {!loading && !isAtBottom ? (
          <div className='pointer-events-none absolute inset-x-0 bottom-3 flex justify-center'>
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
              Latest output
            </Button>
          </div>
        ) : null}
      </div>
      {log || status ? (
        <div className='flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-foreground-muted'>
          <span className='flex flex-wrap gap-x-2'>
            {log ? <span>{lineCount(parsed.lines.length)}</span> : null}
            {status ? <span>{status}</span> : null}
          </span>
          {log && showCollectedAt ? (
            <span>
              {collectedAtPrefix} {log.collectedAt ? (formatCollectedAt ?? formatDateLocale)(log.collectedAt) : ''}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
