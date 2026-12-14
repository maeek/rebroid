'use client'

import { useState, type ReactNode } from 'react'
import { IconPlayerPauseFilled, IconPlayerPlayFilled, IconTrash } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import { Skeleton } from '@/components/ui/skeleton'
import { Visible } from '@/components/ui/visible'
import { usePollingQuery } from '@/hooks/use-polling-query'
import { getDisplayErrorMessage } from '@/lib/error-utils'
import { cn } from '@/lib/utils'
import { formatByteRate, formatPlatformBytes, formatUptime } from '@/shared/ui/platform/platform-detail-parts'
import { PlatformResourceSection } from '@/shared/ui/platform/platform-resource-section'
import { LiveResourceChart } from './live-resource-chart'
import {
  appendLiveStatsSample,
  emptyLiveStatsHistory,
  liveStatsHistoryLimit,
  liveStatsSampleIntervalMs,
  summarizeLiveStats,
  type LiveStatsHistory
} from './live-stats-history'
import type { PlatformContainerStats } from '@/shared/contracts/platform'

const sampleSeconds = liveStatsSampleIntervalMs / 1000

const LiveResourceCard = ({
  label,
  value,
  detail,
  chart,
  loading
}: {
  label: string
  value: ReactNode
  detail: ReactNode
  chart: ReactNode
  loading: boolean
}) => (
  <div className='grid min-w-0 content-start gap-2 rounded-control border border-surface-border/60 p-4'>
    <div className='flex min-w-0 items-baseline justify-between gap-3'>
      <span className='text-sm font-medium text-foreground-muted'>{label}</span>
      <span className='min-w-0 text-right font-mono text-lg/6 font-medium tabular-nums'>
        {loading ? <Skeleton className='h-5 w-16' /> : value}
      </span>
    </div>
    {chart}
    <span className='min-h-4 truncate text-xs text-foreground-muted tabular-nums'>{loading ? null : detail}</span>
  </div>
)

/**
 * CPU, memory and network graphs for one running container, sampled while the page is open. `readStats` must use a
 * route read, not a Server Action: actions run one at a time and would queue ahead of the user's clicks.
 */
export const LiveResourcesSection = ({
  queryKey,
  readStats,
  title = 'Live resources',
  children
}: {
  queryKey: readonly unknown[]
  readStats: (signal: AbortSignal) => Promise<PlatformContainerStats>
  title?: ReactNode
  /** Shown below the graphs, such as the configured limits. */
  children?: ReactNode
}) => {
  const [paused, setPaused] = useState(false)
  const [history, setHistory] = useState<LiveStatsHistory>(emptyLiveStatsHistory)
  const [recorded, setRecorded] = useState<PlatformContainerStats | undefined>()
  const { data: stats, error } = usePollingQuery<PlatformContainerStats>(queryKey, ({ signal }) => readStats(signal), {
    enabled: !paused,
    intervalMs: liveStatsSampleIntervalMs
  })

  // Record each new sample once. The history is page state only and resets when the page closes.
  if (stats && stats !== recorded) {
    setRecorded(stats)
    setHistory(current => appendLiveStatsSample(current, stats, liveStatsHistoryLimit))
  }

  const { points } = history
  const latest = points.at(-1)
  const summary = summarizeLiveStats(points)
  const memoryLimit = latest?.memoryLimitBytes ?? null
  const loading = !latest && !error
  const statsError = error ? getDisplayErrorMessage(error, 'Could not collect live container stats.') : null

  return (
    <PlatformResourceSection
      surface='plain'
      title={title}
      headingSpacing='compact'
      description={
        <span className='inline-flex items-center gap-2'>
          <span
            aria-hidden
            className={cn(
              'size-2 rounded-full',
              paused ? 'bg-foreground-subtle' : 'bg-success motion-safe:animate-pulse'
            )}
          />
          {paused ? 'Paused' : `Live · every ${sampleSeconds} s`}
        </span>
      }
      actions={
        <>
          <Button
            type='button'
            variant='secondary'
            size='sm'
            aria-pressed={paused}
            onClick={() => setPaused(value => !value)}
          >
            {paused ? (
              <IconPlayerPlayFilled
                aria-hidden
                className='size-4'
              />
            ) : (
              <IconPlayerPauseFilled
                aria-hidden
                className='size-4'
              />
            )}
            {paused ? 'Resume' : 'Pause'}
          </Button>
          <Button
            type='button'
            variant='ghost'
            size='sm'
            disabled={points.length === 0}
            onClick={() => setHistory(emptyLiveStatsHistory)}
          >
            <IconTrash
              aria-hidden
              className='size-4'
            />
            Clear
          </Button>
        </>
      }
      contentClassName='gap-3'
    >
      <Visible when={statsError}>
        <Notice
          tone='danger'
          title={statsError}
        />
      </Visible>
      <div className='grid min-w-0 gap-3 md:grid-cols-3'>
        <LiveResourceCard
          label='CPU'
          loading={loading}
          value={latest ? `${latest.cpuPercent.toFixed(1)}%` : '—'}
          detail={`avg ${summary.cpuAverage.toFixed(1)}% · peak ${summary.cpuPeak.toFixed(1)}%`}
          chart={
            <LiveResourceChart
              slots={liveStatsHistoryLimit}
              max={100}
              series={[{ values: points.map(point => point.cpuPercent), className: 'text-primary' }]}
            />
          }
        />
        <LiveResourceCard
          label='Memory'
          loading={loading}
          value={latest ? formatPlatformBytes(latest.memoryBytes) : '—'}
          detail={[
            `peak ${formatPlatformBytes(summary.memoryPeak)}`,
            memoryLimit ? `limit ${formatPlatformBytes(memoryLimit)}` : 'no Docker limit'
          ].join(' · ')}
          chart={
            <LiveResourceChart
              slots={liveStatsHistoryLimit}
              max={memoryLimit ?? undefined}
              series={[{ values: points.map(point => point.memoryBytes), className: 'text-chart-2' }]}
            />
          }
        />
        <LiveResourceCard
          label='Network'
          loading={loading}
          value={
            latest ? (
              // Wraps the upload rate below the download rate in a narrow column instead of cutting it off.
              <span className='inline-flex flex-wrap justify-end gap-x-3'>
                <span className='text-primary'>↓ {formatByteRate(latest.rxBytesPerSecond)}</span>
                <span className='text-chart-4'>↑ {formatByteRate(latest.txBytesPerSecond)}</span>
              </span>
            ) : (
              '—'
            )
          }
          detail={`total ↓ ${formatPlatformBytes(history.rxBytes)} · ↑ ${formatPlatformBytes(history.txBytes)}`}
          chart={
            <LiveResourceChart
              slots={liveStatsHistoryLimit}
              series={[
                { values: points.map(point => point.rxBytesPerSecond), className: 'text-primary' },
                { values: points.map(point => point.txBytesPerSecond), className: 'text-chart-4' }
              ]}
            />
          }
        />
      </div>
      <p className='text-xs text-foreground-muted'>
        Sampled every {sampleSeconds} s while this page is open
        {summary.spanMs > 0 ? ` (${formatUptime(summary.spanMs)} so far)` : ''}. Nothing is stored; the graphs reset
        when you leave.
      </p>
      {children}
    </PlatformResourceSection>
  )
}
