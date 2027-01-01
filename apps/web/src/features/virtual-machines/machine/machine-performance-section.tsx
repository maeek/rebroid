'use client'

import { useState, type ReactNode } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import { Visible } from '@/components/ui/visible'
import { useFailureText } from '@/hooks/use-failure-text'
import { usePollingQuery } from '@/hooks/use-polling-query'
import { getBff } from '@/lib/http/bff'
import { useFormatters } from '@/lib/use-formatters'
import { isVirtualMachineRunning } from '@/shared/model/machines/virtual-machine-power-actions'
import { latestOf, peakOf, useLiveHistory } from '@/shared/ui/platform/live-resources/live-history'
import { LiveResourceCard } from '@/shared/ui/platform/live-resources/live-resource-card'
import { LiveResourceChart } from '@/shared/ui/platform/live-resources/live-resource-chart'
import { LiveResourceFrame } from '@/shared/ui/platform/live-resources/live-resource-frame'
import {
  liveStatsHistoryLimit,
  liveStatsSampleIntervalMs
} from '@/shared/ui/platform/live-resources/live-stats-history'
import { LineKey } from '@/shared/ui/platform/usage-history/history-chart'
import { UsageRangeSwitch, type UsageView } from '@/shared/ui/platform/usage-history/usage-range-switch'
import {
  appendMachinePerformanceSample,
  emptyMachinePerformanceHistory,
  type MachinePerformanceHistory,
  type MachinePerformancePoint
} from './machine-performance-history'
import { MachineUsageHistory, machineMetricsPath } from './machine-usage-history'
import type { MachineMetrics } from '@/shared/contracts/metrics'
import type {
  HostReadStatus,
  VirtualMachineStatsRead,
  VirtualMachineSummary
} from '@/shared/contracts/virtual-machines'
import type { Metric } from '@/shared/ui/metric-colors'

type MachineState = VirtualMachineSummary['state']

const emptyReason = ({ hostUnavailable, noStats }: { hostUnavailable: boolean; noStats: boolean }) => {
  if (hostUnavailable) return 'unreachable'
  return noStats ? 'noStats' : null
}

type Rate = { label: string; metric: Metric; value: string }

const RatePair = ({ incoming, outgoing }: { incoming: Rate; outgoing: Rate }) => (
  <span className='inline-flex flex-wrap justify-end gap-x-4 gap-y-1'>
    {[incoming, outgoing].map(({ label, metric, value }) => (
      <span key={label}>
        <span className='inline-flex items-center gap-1.5 font-sans text-xs font-medium'>
          <LineKey
            metric={metric}
            dashed={metric === outgoing.metric}
          />
          {label}
        </span>{' '}
        <span className='whitespace-nowrap'>{value}</span>
      </span>
    ))}
  </span>
)

const storedPoint = ({ history }: MachineMetrics, index: number, time: number): MachinePerformancePoint => ({
  time,
  cpuPercent: history.cpuPercent[index],
  memoryBytes: history.memoryBytes[index],
  memoryTotalBytes: history.memoryTotalBytes[index],
  diskReadBytesPerSecond: history.readBytesPerSecond[index],
  diskWriteBytesPerSecond: history.writtenBytesPerSecond[index],
  networkReceivedBytesPerSecond: history.receivedBytesPerSecond[index],
  networkSentBytesPerSecond: history.sentBytesPerSecond[index]
})

/**
 * CPU, memory, disk and network of a running machine in the last minutes: live from libvirt's domain statistics, and
 * before the page was open as its host stored them.
 */
const MachineLivePerformance = ({
  hostId,
  uuid,
  stored,
  switcher
}: {
  hostId: string
  uuid: string
  /** Whether its host stores measurements. */
  stored: boolean
  /** The choice between this and the stored history, where there is one. */
  switcher?: ReactNode
}) => {
  const t = useTranslations('virtualMachines.machine.performance')
  const tLive = useTranslations('sharedUi.liveResources')
  const intl = useFormatter()
  const format = useFormatters()
  const failureText = useFailureText()
  const [paused, setPaused] = useState(false)
  const [history, setHistory] = useState<MachinePerformanceHistory>(emptyMachinePerformanceHistory)
  const [recorded, setRecorded] = useState<VirtualMachineStatsRead['stats']>(null)
  const { data, error } = usePollingQuery<VirtualMachineStatsRead>(
    ['virtual-machines', 'machine-stats', hostId, uuid],
    ({ signal }) =>
      getBff(
        `/api/bff/virtual-machines/machines/${encodeURIComponent(hostId)}/${encodeURIComponent(uuid)}/stats`,
        signal
      ),
    { enabled: !paused, intervalMs: liveStatsSampleIntervalMs }
  )
  const stats = data?.stats ?? null

  // Record each new sample once.
  if (stats && stats !== recorded) {
    setRecorded(stats)
    setHistory(current => appendMachinePerformanceSample(current, stats, liveStatsHistoryLimit))
  }

  const { points, window, clear } = useLiveHistory<MachineMetrics, MachinePerformancePoint>(
    history.points,
    stored ? { path: machineMetricsPath(hostId, uuid), pointOf: storedPoint } : null,
    paused
  )
  const percent = (value: number | null) =>
    value === null
      ? '—'
      : intl.number(value / 100, { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 })
  const bytes = (value: number | null) => (value === null ? '—' : format.bytes(value))
  const rateText = (value: number | null) => (value === null ? '—' : `${format.bytes(Math.round(value))}/s`)
  type Value = Exclude<keyof MachinePerformancePoint, 'time'>
  const valuesOf = (name: Value) => points.map(point => point[name])
  const latest = (name: Value) => latestOf(points, point => point[name])
  const peak = (name: Value) => peakOf(points, point => point[name])
  const vcpus = history.last?.vcpus ?? null
  const memoryTotal = latest('memoryTotalBytes')
  const hostUnavailable = data !== undefined && data.host.state !== 'connected'
  const emptyKey = emptyReason({ hostUnavailable, noStats: data !== undefined && !stats })
  const loading = !points.length && !error && !emptyKey
  const failure = error ? failureText.message(error, t('failed')) : null

  return (
    <LiveResourceFrame
      title={t('title')}
      switcher={switcher}
      paused={paused}
      onPausedChange={setPaused}
      canClear={points.length > 0}
      onClear={clear}
      unavailable={emptyKey ? t(`empty.${emptyKey}`) : null}
      failure={failure}
    >
      <Visible when={!emptyKey}>
        <div className='grid min-w-0 gap-3 md:grid-cols-2'>
          <LiveResourceCard
            label={t('cpu')}
            loading={loading}
            value={percent(latest('cpuPercent'))}
            detail={vcpus === null ? null : t('cpuDetail', { cpus: vcpus, peak: percent(peak('cpuPercent')) })}
            chart={
              <LiveResourceChart
                window={window}
                max={100}
                series={[{ values: valuesOf('cpuPercent'), metric: 'cpu' }]}
              />
            }
          />
          <LiveResourceCard
            label={t('memory')}
            loading={loading}
            value={bytes(latest('memoryBytes'))}
            detail={
              memoryTotal
                ? t('memoryDetail', { peak: bytes(peak('memoryBytes')), total: format.bytes(memoryTotal) })
                : t('memoryDetailNoTotal', { peak: bytes(peak('memoryBytes')) })
            }
            chart={
              <LiveResourceChart
                window={window}
                max={memoryTotal ?? undefined}
                series={[{ values: valuesOf('memoryBytes'), metric: 'memory' }]}
              />
            }
          />
          <LiveResourceCard
            label={t('disk')}
            loading={loading}
            value={
              points.length ? (
                <RatePair
                  incoming={{ label: t('read'), metric: 'disk', value: rateText(latest('diskReadBytesPerSecond')) }}
                  outgoing={{
                    label: t('write'),
                    metric: 'diskWrite',
                    value: rateText(latest('diskWriteBytesPerSecond'))
                  }}
                />
              ) : (
                '—'
              )
            }
            detail={t('diskDetail', {
              read: rateText(peak('diskReadBytesPerSecond')),
              write: rateText(peak('diskWriteBytesPerSecond'))
            })}
            chart={
              <LiveResourceChart
                window={window}
                series={[
                  { values: valuesOf('diskReadBytesPerSecond'), metric: 'disk' },
                  { values: valuesOf('diskWriteBytesPerSecond'), metric: 'diskWrite' }
                ]}
              />
            }
          />
          <LiveResourceCard
            label={t('network')}
            loading={loading}
            value={
              points.length ? (
                <RatePair
                  incoming={{
                    label: t('receive'),
                    metric: 'networkIn',
                    value: rateText(latest('networkReceivedBytesPerSecond'))
                  }}
                  outgoing={{
                    label: t('send'),
                    metric: 'networkOut',
                    value: rateText(latest('networkSentBytesPerSecond'))
                  }}
                />
              ) : (
                '—'
              )
            }
            detail={t('networkDetail', {
              received: rateText(peak('networkReceivedBytesPerSecond')),
              sent: rateText(peak('networkSentBytesPerSecond'))
            })}
            chart={
              <LiveResourceChart
                window={window}
                series={[
                  { values: valuesOf('networkReceivedBytesPerSecond'), metric: 'networkIn' },
                  { values: valuesOf('networkSentBytesPerSecond'), metric: 'networkOut' }
                ]}
              />
            }
          />
        </div>
        <p className='text-xs text-foreground-muted'>
          {t('memorySource')}
          {switcher ? null : ` ${tLive('sampling')}`}
        </p>
      </Visible>
    </LiveResourceFrame>
  )
}

/**
 * What a machine uses now, or used before. One that does not run has only its past, and one on a host over SSH, where
 * nobody measures it, has only its present.
 */
export const MachinePerformanceSection = ({
  hostId,
  hostKind,
  uuid,
  state
}: {
  hostId: string
  hostKind: HostReadStatus['kind']
  uuid: string
  state: MachineState
}) => {
  const [chosen, setChosen] = useState<UsageView>('live')
  const running = isVirtualMachineRunning(state)
  if (hostKind === 'ssh')
    return running ? (
      <MachineLivePerformance
        hostId={hostId}
        uuid={uuid}
        stored={false}
      />
    ) : null
  const view = chosen === 'live' && !running ? '1h' : chosen
  const switcher = (
    <UsageRangeSwitch
      value={view}
      live={running}
      onValueChange={setChosen}
    />
  )
  return view === 'live' ? (
    <MachineLivePerformance
      hostId={hostId}
      uuid={uuid}
      stored
      switcher={switcher}
    />
  ) : (
    <MachineUsageHistory
      hostId={hostId}
      uuid={uuid}
      range={view}
      switcher={switcher}
    />
  )
}
