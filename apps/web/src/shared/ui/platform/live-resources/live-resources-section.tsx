'use client'

import { useState, type ReactNode } from 'react'
import { IconPlayerPauseFilled, IconPlayerPlayFilled, IconTrash } from '@tabler/icons-react'
import { useFormatter, useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import { Skeleton } from '@/components/ui/skeleton'
import { StatusDot } from '@/components/ui/status-dot'
import { Visible } from '@/components/ui/visible'
import { useFailureText } from '@/hooks/use-failure-text'
import { usePollingQuery } from '@/hooks/use-polling-query'
import { useFormatters } from '@/lib/use-formatters'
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

export const LiveResourceCard = ({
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
    <div className='flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1'>
      <span className='shrink-0 text-sm font-medium text-foreground-muted'>{label}</span>
      <span className='ml-auto min-w-0 max-w-full text-right font-mono text-lg/6 font-medium tabular-nums'>
        {loading ? <Skeleton className='h-5 w-16' /> : value}
      </span>
    </div>
    {chart}
    <span className='min-h-4 text-xs text-foreground-muted tabular-nums [overflow-wrap:anywhere]'>
      {loading ? null : detail}
    </span>
  </div>
)

/**
 * CPU, memory and network graphs for one running container, sampled while the page is open. `readStats` must use a
 * route read, not a Server Action: actions run one at a time and would queue ahead of the user's clicks.
 */
export const LiveResourcesSection = ({
  queryKey,
  readStats,
  title,
  children
}: {
  queryKey: readonly unknown[]
  readStats: (signal: AbortSignal) => Promise<PlatformContainerStats>
  title?: ReactNode
  /** Shown below the graphs, such as the configured limits. */
  children?: ReactNode
}) => {
  const t = useTranslations('sharedUi.liveResources')
  const intl = useFormatter()
  const format = useFormatters()
  const percent = (value: number) =>
    intl.number(value / 100, { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 })
  const failureText = useFailureText()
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
  const statsError = error ? failureText.message(error, t('statsFailed')) : null

  return (
    <PlatformResourceSection
      surface='plain'
      title={title ?? t('title')}
      headingSpacing='compact'
      description={
        <span className='inline-flex items-center gap-2'>
          <StatusDot
            tone={paused ? 'neutral' : 'success'}
            pulse={!paused}
          />
          {paused ? t('paused') : t('live', { seconds: sampleSeconds })}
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
            {paused ? t('resume') : t('pause')}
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
            {t('clear')}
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
          label={t('cpu')}
          loading={loading}
          value={latest ? percent(latest.cpuPercent) : '—'}
          detail={t('cpuDetail', { average: percent(summary.cpuAverage), peak: percent(summary.cpuPeak) })}
          chart={
            <LiveResourceChart
              slots={liveStatsHistoryLimit}
              max={100}
              series={[{ values: points.map(point => point.cpuPercent), className: 'text-primary' }]}
            />
          }
        />
        <LiveResourceCard
          label={t('memory')}
          loading={loading}
          value={latest ? format.bytes(latest.memoryBytes) : '—'}
          detail={
            memoryLimit
              ? t('memoryDetail', { peak: format.bytes(summary.memoryPeak), limit: format.bytes(memoryLimit) })
              : t('memoryDetailNoLimit', { peak: format.bytes(summary.memoryPeak) })
          }
          chart={
            <LiveResourceChart
              slots={liveStatsHistoryLimit}
              max={memoryLimit ?? undefined}
              series={[{ values: points.map(point => point.memoryBytes), className: 'text-chart-2' }]}
            />
          }
        />
        <LiveResourceCard
          label={t('network')}
          loading={loading}
          value={
            latest ? (
              // Wraps the upload rate below the download rate in a narrow column instead of cutting it off.
              <span className='inline-flex flex-wrap justify-end gap-x-3'>
                <span className='text-primary'>{`↓ ${format.byteRate(latest.rxBytesPerSecond)}`}</span>
                <span className='text-chart-4'>{`↑ ${format.byteRate(latest.txBytesPerSecond)}`}</span>
              </span>
            ) : (
              '—'
            )
          }
          detail={t('networkDetail', { received: format.bytes(history.rxBytes), sent: format.bytes(history.txBytes) })}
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
        {summary.spanMs > 0
          ? t('samplingWithSpan', { seconds: sampleSeconds, span: format.uptime(summary.spanMs) })
          : t('sampling', { seconds: sampleSeconds })}
      </p>
      {children}
    </PlatformResourceSection>
  )
}
