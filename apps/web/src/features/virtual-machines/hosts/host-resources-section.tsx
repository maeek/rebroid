'use client'

import { useState, type ReactNode } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { usePollingQuery } from '@/hooks/use-polling-query'
import { getBff } from '@/lib/http/bff'
import { useFormatters } from '@/lib/use-formatters'
import { LiveResourceCard } from '@/shared/ui/platform/live-resources/live-resource-card'
import { LiveResourceChart } from '@/shared/ui/platform/live-resources/live-resource-chart'
import { LiveResourceFrame } from '@/shared/ui/platform/live-resources/live-resource-frame'
import {
  liveStatsHistoryLimit,
  liveStatsSampleIntervalMs
} from '@/shared/ui/platform/live-resources/live-stats-history'
import { appendHostResourceSample, emptyHostResourceHistory, type HostResourceHistory } from './host-resources-model'
import type { VirtualMachineHost, VirtualMachineHostResources } from '@/shared/contracts/virtual-machines'

/** Live CPU and memory of a connected host, from libvirt's node statistics, in the style of a container's graphs. */
export const HostResourcesSection = ({
  host,
  switcher
}: {
  host: VirtualMachineHost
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

  // Record each new sample once. The history is page state only and resets when the page closes.
  if (resources && resources !== recorded) {
    setRecorded(resources)
    setHistory(current => appendHostResourceSample(current, resources, liveStatsHistoryLimit))
  }

  const percent = (value: number) =>
    intl.number(value / 100, { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 })
  const { points } = history
  const latest = points.at(-1)
  const cpuCount = history.last?.cpuCount
  const peakCpu = points.reduce((peak, point) => Math.max(peak, point.cpuPercent), 0)
  const peakMemory = points.reduce((peak, point) => Math.max(peak, point.memoryBytes), 0)
  const memoryTotal = latest?.memoryTotalBytes
  const loading = !latest && !error
  const failure = error ? failureText.message(error, t('failed')) : null

  return (
    <LiveResourceFrame
      title={t('title')}
      switcher={switcher}
      paused={paused}
      onPausedChange={setPaused}
      canClear={points.length > 0}
      onClear={() => setHistory(current => ({ points: [], last: current.last }))}
      failure={failure}
    >
      <div className='grid min-w-0 gap-3 md:grid-cols-2'>
        <LiveResourceCard
          label={t('cpu')}
          loading={loading}
          value={latest ? percent(latest.cpuPercent) : '—'}
          detail={t('cpuDetail', { cpus: cpuCount ?? 0, peak: percent(peakCpu) })}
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
            memoryTotal ? t('memoryDetail', { peak: format.bytes(peakMemory), total: format.bytes(memoryTotal) }) : null
          }
          chart={
            <LiveResourceChart
              slots={liveStatsHistoryLimit}
              max={memoryTotal}
              series={[{ values: points.map(point => point.memoryBytes), className: 'text-chart-2' }]}
            />
          }
        />
      </div>
      {switcher ? null : <p className='text-xs text-foreground-muted'>{t('sampling')}</p>}
    </LiveResourceFrame>
  )
}
