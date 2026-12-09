'use client'

import { ReactNode, useMemo } from 'react'
import { IconArrowDown, IconRefresh } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { MutationButton } from '@/components/ui/mutation-button'
import { Skeleton } from '@/components/ui/skeleton'
import { Visible } from '@/components/ui/visible'
import { useFollowOutput } from '@/hooks/use-follow-output'
import { useRefreshConfirmation, type RefreshResult } from '@/hooks/use-refresh-confirmation'
import { formatDateLocale } from '@/lib/format'
import { cn } from '@/lib/utils'
import { StateIllustration } from '@/shared/ui/state-illustration'
import { parseLogOutput } from './ansi-log-output'

type LogsConsoleEntry = {
  collectedAt: string
  output: string
}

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
  showCollectedAt = true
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
}) => {
  const output = log?.output || ''
  const parsedOutput = useMemo(() => parseLogOutput(output), [output])
  const { outputRef, onScroll, isAtBottom, scrollToLatest } = useFollowOutput<HTMLPreElement>(output, followOutput)
  const refreshConfirmation = useRefreshConfirmation(isRefreshing, refreshResult)

  return (
    <div className={cn('grid min-h-0 min-w-0 grid-rows-[auto_minmax(0,1fr)_auto] gap-4', className)}>
      <div className='flex items-end justify-between gap-3 max-sm:flex-col max-sm:items-stretch'>
        <Visible when={controls}>
          <div className='min-w-0 flex-1'>{controls}</div>
        </Visible>
        <div className='ml-auto flex shrink-0 items-center gap-2'>
          <CopyButton
            size='md'
            value={parsedOutput.text}
            disabled={loading || !parsedOutput.text}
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
            'min-h-0 overflow-auto transform-gpu rounded-control border border-surface-border/45 bg-surface-band/55 p-4 font-mono text-xs leading-5 text-foreground-muted supports-[backdrop-filter]:bg-background/34',
            outputClassName
          )}
        >
          {loading ? (
            <Skeleton
              as='span'
              className='block h-4 w-96 max-w-full'
            />
          ) : parsedOutput.text ? (
            parsedOutput.content
          ) : (
            <span className='flex items-center gap-2 whitespace-normal'>
              <StateIllustration
                kind='activity'
                size='inline'
                align='start'
              />
              {emptyMessage}
            </span>
          )}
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
      <Visible when={log && showCollectedAt}>
        <p className='text-xs text-foreground-muted'>
          {collectedAtPrefix}{' '}
          {log?.collectedAt
            ? formatCollectedAt
              ? formatCollectedAt(log.collectedAt)
              : formatDateLocale(log.collectedAt)
            : ''}
        </p>
      </Visible>
    </div>
  )
}
