'use client'

import { useState, type ReactNode } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { usePollingQuery } from '@/hooks/use-polling-query'
import { getBff } from '@/lib/http/bff'
import { useFormatters } from '@/lib/use-formatters'
import { latestOf, peakOf, useLiveHistory } from '@/shared/ui/platform/live-resources/live-history'
import { LiveResourceCard } from '@/shared/ui/platform/live-resources/live-resource-card'
import { LiveResourceChart } from '@/shared/ui/platform/live-resources/live-resource-chart'
import { LiveResourceFrame } from '@/shared/ui/platform/live-resources/live-resource-frame'
import {
  liveStatsHistoryLimit,
  liveStatsSampleIntervalMs
} from '@/shared/ui/platform/live-resources/live-stats-history'
import { hostMetricsPath } from '@/shared/ui/platform/usage-history/host-usage-history'
import {
  appendHostResourceSample,
  emptyHostResourceHistory,
  type HostResourceHistory,
  type HostResourcePoint
} from './host-resources-model'
import type { HostMetrics } from '@/shared/contracts/metrics'
import type { VirtualMachineHost, VirtualMachineHostResources } from '@/shared/contracts/virtual-machines'

const storedPoint = ({ history }: HostMetrics, index: number, time: number): HostResourcePoint => ({
  time,
  cpuPercent: history.cpuPercent[index],
  memoryBytes: history.memoryUsedBytes[index],
  memoryTotalBytes: history.memoryTotalBytes[index]
})

/**
 * CPU and memory of a connected host in the last minutes: live from libvirt's node statistics, and before the page was
 * open as the host stored them.
 */
export const HostResourcesSection = ({
  host,
  metricsHostId,
  switcher
}: {
  host: VirtualMachineHost
  /** The host in the stored measurements. Left out for one that stores none. */
  metricsHostId?: string
  /** The choice between this and the stored history, where there is one. */
  switcher?: ReactNode
}) => {
  const t = useTranslations('virtualMachines.hosts.resources')
  const intl = useFormatter()
  const format = useFormatters()
  const failureText = useFailureText()
  const [paused, setPaused] = useState(false)
  const [history, setHistory] = useState<HostResourceHistory>(emptyHostResourceHistory)
  const [recorded, setRecorded] = useState<VirtualMachineHostResources | undefined>()
  const { data: resources, error } = usePollingQuery<VirtualMachineHostResources>(
    ['virtual-machines', 'host-resources', host.id],
    ({ signal }) => getBff(`/api/bff/virtual-machines/hosts/${encodeURIComponent(host.id)}/resources`, signal),
    { enabled: !paused, intervalMs: liveStatsSampleIntervalMs }
  )

  // Record each new sample once.
  if (resources && resources !== recorded) {
    setRecorded(resources)
    setHistory(current => appendHostResourceSample(current, resources, liveStatsHistoryLimit))
  }

  const percent = (value: number | null) =>
    value === null
      ? '—'
      : intl.number(value / 100, { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 })
  const { points, window, clear } = useLiveHistory<HostMetrics, HostResourcePoint>(
    history.points,
    metricsHostId ? { path: hostMetricsPath(metricsHostId), pointOf: storedPoint } : null,
    paused
  )
  const memory = latestOf(points, point => point.memoryBytes)
  const cpuCount = history.last?.cpuCount
  const peakCpu = peakOf(points, point => point.cpuPercent)
  const peakMemory = peakOf(points, point => point.memoryBytes)
  const memoryTotal = latestOf(points, point => point.memoryTotalBytes)
  const loading = !points.length && !error
  const failure = error ? failureText.message(error, t('failed')) : null

  return (
    <LiveResourceFrame
      title={t('title')}
      switcher={switcher}
      paused={paused}
      onPausedChange={setPaused}
      canClear={points.length > 0}
      onClear={clear}
      failure={failure}
    >
      <div className='grid min-w-0 gap-3 md:grid-cols-2'>
        <LiveResourceCard
          label={t('cpu')}
          loading={loading}
          value={percent(latestOf(points, point => point.cpuPercent))}
          detail={cpuCount === undefined ? null : t('cpuDetail', { cpus: cpuCount, peak: percent(peakCpu) })}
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
            memoryTotal
              ? t('memoryDetail', { peak: format.bytes(peakMemory ?? 0), total: format.bytes(memoryTotal) })
              : null
          }
          chart={
            <LiveResourceChart
              window={window}
              max={memoryTotal ?? undefined}
              series={[{ values: points.map(point => point.memoryBytes), metric: 'memory' }]}
            />
          }
        />
      </div>
      {switcher ? null : <p className='text-xs text-foreground-muted'>{t('sampling')}</p>}
    </LiveResourceFrame>
  )
}
