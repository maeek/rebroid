'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { isMeasured } from './history-model'
import { HostDisks, HostSensors } from './host-usage-details'
import { historyWindowOf, UsageCard, UsagePairCard, useUsageFormats } from './usage-cards'
import { UsageHistoryFrame } from './usage-history-frame'
import { useUsageHistory } from './use-usage-history'
import type { HostMetrics, MetricRange } from '@/shared/contracts/metrics'
import type { Metric } from '@/shared/ui/metric-colors'

const nothing: number[] = []

const useNotice = (metrics: HostMetrics | undefined) => {
  const t = useTranslations('sharedUi.usageHistory')
  if (!metrics) return null
  if (metrics.state === 'unsupported') return t('unsupported')
  if (metrics.state === 'away') return t('away')
  return metrics.at.length ? null : t('waiting')
}

/** Where the stored measurements of a host are. */
export const hostMetricsPath = (hostId: string) => `/api/bff/platform/hosts/${encodeURIComponent(hostId)}/metrics`

/** What a host used: CPU, memory, disks, load, network and temperatures, as far as it reports them. */
export const HostUsageHistory = ({
  hostId,
  range,
  switcher,
  whenUnsupported
}: {
  /** `local` is the host Rebroid runs on. */
  hostId: string
  range: MetricRange
  switcher: ReactNode
  /** Shows in place of the notice for a host that measures nothing. */
  whenUnsupported?: ReactNode
}) => {
  const t = useTranslations('sharedUi.usageHistory')
  const format = useUsageFormats()
  const { data, error } = useUsageHistory<HostMetrics>(hostMetricsPath(hostId), range)
  const notice = useNotice(data)
  if (data?.state === 'unsupported' && whenUnsupported) return whenUnsupported
  const now = data?.now
  const history = data?.history
  const window = historyWindowOf(data)
  const valuesOf = (name: keyof HostMetrics['history']) => history?.[name] ?? nothing
  const totalOf = (name: 'memoryTotalBytes' | 'diskTotalBytes') =>
    now?.[name] ?? valuesOf(name).findLast(value => value !== null)
  // A line needs the newest value too, which the graph gets up to half a minute later.
  const pair = (name: keyof HostMetrics['history'], metric: Metric, label: string) => ({
    label,
    metric,
    values: valuesOf(name),
    now: now ? now[name] : null
  })
  const memoryTotal = totalOf('memoryTotalBytes')
  const diskTotal = totalOf('diskTotalBytes')
  // The history is on the host, so there is none to draw without its agent.
  const showsCharts = data?.state !== 'unsupported' && data?.state !== 'away'

  return (
    <UsageHistoryFrame
      title={t('title')}
      history={data}
      switcher={data?.state === 'away' ? null : switcher}
      notice={notice}
      error={error}
    >
      {showsCharts ? (
        <div className='grid min-w-0 gap-3 md:grid-cols-2 xl:grid-cols-3'>
          <UsageCard
            label={t('cpu')}
            metric='cpu'
            window={window}
            values={valuesOf('cpuPercent')}
            now={now ? now.cpuPercent : null}
            max={100}
            format={format.percent}
            detail={now ? t('cpus', { count: now.cpuCount }) : null}
          />
          <UsageCard
            label={t('memory')}
            metric='memory'
            window={window}
            values={valuesOf('memoryUsedBytes')}
            now={now ? now.memoryUsedBytes : null}
            max={memoryTotal}
            bytes
            format={format.bytes}
            detail={memoryTotal ? t('of', { total: format.bytes(memoryTotal) }) : null}
          />
          <UsageCard
            label={t('load')}
            metric='load'
            window={window}
            values={valuesOf('load1')}
            now={now ? now.load1 : null}
            format={format.load}
          />
          <UsagePairCard
            label={t('processorTemperature')}
            window={window}
            lines={[pair('cpuCelsius', 'cpu', t('cpu')), pair('gpuCelsius', 'gpu', t('gpu'))]}
            floor={60}
            min={20}
            format={format.celsius}
          />
          <UsagePairCard
            label={t('storageTemperature')}
            window={window}
            lines={[pair('diskCelsius', 'disk', t('disk')), pair('memoryCelsius', 'memory', t('memory'))]}
            floor={60}
            min={20}
            format={format.celsius}
          />
          <UsagePairCard
            label={t('network')}
            window={window}
            lines={[
              pair('receivedBytesPerSecond', 'networkIn', t('received')),
              pair('sentBytesPerSecond', 'networkOut', t('sent'))
            ]}
            floor={1024}
            bytes
            format={format.rate}
          />
          {isMeasured(valuesOf('diskUsedBytes')) || now?.diskUsedBytes ? (
            <UsageCard
              label={t('disk')}
              metric='disk'
              window={window}
              values={valuesOf('diskUsedBytes')}
              now={now ? now.diskUsedBytes : null}
              max={diskTotal}
              bytes
              format={format.bytes}
              detail={diskTotal ? t('of', { total: format.bytes(diskTotal) }) : null}
            />
          ) : null}
          {now ? <HostDisks disks={now.disks} /> : null}
        </div>
      ) : null}
      {now ? <HostSensors temperatures={now.temperatures} /> : null}
    </UsageHistoryFrame>
  )
}
