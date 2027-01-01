'use client'

import { useState, type ReactNode } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { usePollingQuery } from '@/hooks/use-polling-query'
import { useFormatters } from '@/lib/use-formatters'
import { LineKey } from '@/shared/ui/platform/usage-history/history-chart'
import { latestOf, transferredOf, useLiveHistory } from './live-history'
import { LiveResourceCard } from './live-resource-card'
import { LiveResourceChart } from './live-resource-chart'
import { LiveResourceFrame } from './live-resource-frame'
import {
  appendLiveStatsSample,
  emptyLiveStatsHistory,
  liveStatsHistoryLimit,
  liveStatsSampleIntervalMs,
  summarizeLiveStats,
  type LiveStatsHistory,
  type LiveStatsPoint
} from './live-stats-history'
import type { ContainerMetrics } from '@/shared/contracts/metrics'
import type { PlatformContainerStats } from '@/shared/contracts/platform'

const storedPoint = ({ history }: ContainerMetrics, index: number, time: number): LiveStatsPoint => ({
  time,
  cpuPercent: history.cpuPercent[index],
  memoryBytes: history.memoryBytes[index],
  memoryLimitBytes: history.memoryLimitBytes[index],
  rxBytesPerSecond: history.receivedBytesPerSecond[index],
  txBytesPerSecond: history.sentBytesPerSecond[index]
})

/**
 * CPU, memory and network graphs for one running container: the last minutes, sampled while the page is open and before
 * that as Rebroid stored them. `readStats` must use a route read, not a Server Action: actions run one at a time and
 * would queue ahead of the user's clicks.
 */
export const LiveResourcesSection = ({
  queryKey,
  readStats,
  stored,
  title,
  switcher,
  children
}: {
  queryKey: readonly unknown[]
  readStats: (signal: AbortSignal) => Promise<PlatformContainerStats>
  /** The stored measurements of the container, which only administrators can read. */
  stored?: { path: string; query?: Record<string, string> }
  title?: ReactNode
  /** The choice between this and the stored history, where there is one. */
  switcher?: ReactNode
  /** Shown below the graphs, such as the configured limits. */
  children?: ReactNode
}) => {
  const t = useTranslations('sharedUi.liveResources')
  const intl = useFormatter()
  const format = useFormatters()
  const percent = (value: number | null | undefined) =>
    value == null
      ? '—'
      : intl.number(value / 100, { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 })
  const rate = (value: number | null) => (value === null ? '—' : format.byteRate(value))
  const failureText = useFailureText()
  const [paused, setPaused] = useState(false)
  const [history, setHistory] = useState<LiveStatsHistory>(emptyLiveStatsHistory)
  const [recorded, setRecorded] = useState<PlatformContainerStats | undefined>()
  const { data: stats, error } = usePollingQuery<PlatformContainerStats>(queryKey, ({ signal }) => readStats(signal), {
    enabled: !paused,
    intervalMs: liveStatsSampleIntervalMs
  })

  // Record each new sample once.
  if (stats && stats !== recorded) {
    setRecorded(stats)
    setHistory(current => appendLiveStatsSample(current, stats, liveStatsHistoryLimit))
  }

  const { points, window, clear } = useLiveHistory<ContainerMetrics, LiveStatsPoint>(
    history.points,
    stored ? { ...stored, pointOf: storedPoint } : null,
    paused
  )
  const summary = summarizeLiveStats(points)
  const memory = latestOf(points, point => point.memoryBytes)
  const memoryLimit = points.at(-1)?.memoryLimitBytes ?? null
  const loading = !points.length && !error
  const statsError = error ? failureText.message(error, t('statsFailed')) : null

  return (
    <LiveResourceFrame
      title={title ?? t('title')}
      switcher={switcher}
      paused={paused}
      onPausedChange={setPaused}
      canClear={points.length > 0}
      onClear={clear}
      failure={statsError}
    >
      <div className='grid min-w-0 gap-3 md:grid-cols-3'>
        <LiveResourceCard
          label={t('cpu')}
          loading={loading}
          value={percent(latestOf(points, point => point.cpuPercent))}
          detail={t('cpuDetail', { average: percent(summary.cpuAverage), peak: percent(summary.cpuPeak) })}
          chart={
            <LiveResourceChart
              window={window}
              max={100}
              series={[{ values: points.map(point => point.cpuPercent), metric: 'cpu' }]}
            />
          }
        />
        <LiveResourceCard
          label={t('memory')}
          loading={loading}
          value={memory === null ? '—' : format.bytes(memory)}
          detail={
            memoryLimit
              ? t('memoryDetail', { peak: format.bytes(summary.memoryPeak), limit: format.bytes(memoryLimit) })
              : t('memoryDetailNoLimit', { peak: format.bytes(summary.memoryPeak) })
          }
          chart={
            <LiveResourceChart
              window={window}
              max={memoryLimit ?? undefined}
              series={[{ values: points.map(point => point.memoryBytes), metric: 'memory' }]}
            />
          }
        />
        <LiveResourceCard
          label={t('network')}
          loading={loading}
          value={
            points.length ? (
              // Wraps the upload rate below the download rate in a narrow column instead of cutting it off.
              <span className='inline-flex flex-wrap justify-end gap-x-3'>
                <span className='inline-flex items-center gap-1.5'>
                  <LineKey metric='networkIn' />
                  {`↓ ${rate(latestOf(points, point => point.rxBytesPerSecond))}`}
                </span>
                <span className='inline-flex items-center gap-1.5'>
                  <LineKey
                    metric='networkOut'
                    dashed
                  />
                  {`↑ ${rate(latestOf(points, point => point.txBytesPerSecond))}`}
                </span>
              </span>
            ) : (
              '—'
            )
          }
          detail={t('networkDetail', {
            received: format.bytes(Math.round(transferredOf(points, point => point.rxBytesPerSecond))),
            sent: format.bytes(Math.round(transferredOf(points, point => point.txBytesPerSecond)))
          })}
          chart={
            <LiveResourceChart
              window={window}
              series={[
                { values: points.map(point => point.rxBytesPerSecond), metric: 'networkIn' },
                { values: points.map(point => point.txBytesPerSecond), metric: 'networkOut' }
              ]}
            />
          }
        />
      </div>
      {switcher ? null : (
        <p className='text-xs text-foreground-muted'>
          {summary.spanMs > 0 ? t('samplingWithSpan', { span: format.uptime(summary.spanMs) }) : t('sampling')}
        </p>
      )}
      {children}
    </LiveResourceFrame>
  )
}
