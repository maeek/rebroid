import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import {
  historyWindowOf,
  UsageCard,
  UsagePairCard,
  useUsageFormats
} from '@/shared/ui/platform/usage-history/usage-cards'
import { UsageHistoryFrame } from '@/shared/ui/platform/usage-history/usage-history-frame'
import { useUsageHistory } from '@/shared/ui/platform/usage-history/use-usage-history'
import type { MachineMetrics, MetricRange } from '@/shared/contracts/metrics'

const nothing: number[] = []

const useNotice = (metrics: MachineMetrics | undefined) => {
  const t = useTranslations('sharedUi.usageHistory')
  if (!metrics) return null
  if (metrics.state !== 'measured') return t(metrics.state)
  return metrics.at.length ? null : t('noneInRange')
}

/** Where the stored measurements of a machine are. */
export const machineMetricsPath = (hostId: string, uuid: string) =>
  `/api/bff/virtual-machines/machines/${encodeURIComponent(hostId)}/${encodeURIComponent(uuid)}/metrics`

/** What a machine used: CPU, memory, disks and network, as its host measured them. */
export const MachineUsageHistory = ({
  hostId,
  uuid,
  range,
  switcher
}: {
  hostId: string
  uuid: string
  range: MetricRange
  switcher: ReactNode
}) => {
  const tMachine = useTranslations('virtualMachines.machine.performance')
  const t = useTranslations('sharedUi.usageHistory')
  const format = useUsageFormats()
  const { data, error } = useUsageHistory<MachineMetrics>(machineMetricsPath(hostId, uuid), range)
  const notice = useNotice(data)
  const window = historyWindowOf(data)
  const valuesOf = (name: keyof MachineMetrics['history']) => data?.history[name] ?? nothing
  const memoryTotal = valuesOf('memoryTotalBytes').findLast(value => value !== null)

  return (
    <UsageHistoryFrame
      title={tMachine('title')}
      history={data}
      switcher={switcher}
      notice={notice}
      error={error}
    >
      {!data || data.state === 'measured' ? (
        <>
          <div className='grid min-w-0 gap-3 md:grid-cols-2'>
            <UsageCard
              label={t('cpu')}
              metric='cpu'
              window={window}
              values={valuesOf('cpuPercent')}
              max={100}
              format={format.percent}
            />
            <UsageCard
              label={t('memory')}
              metric='memory'
              window={window}
              values={valuesOf('memoryBytes')}
              max={memoryTotal}
              floor={1024 ** 2}
              bytes
              format={format.bytes}
              detail={memoryTotal ? t('of', { total: format.bytes(memoryTotal) }) : null}
            />
            <UsagePairCard
              label={tMachine('disk')}
              window={window}
              lines={[
                { label: t('read'), metric: 'disk', values: valuesOf('readBytesPerSecond') },
                { label: t('written'), metric: 'diskWrite', values: valuesOf('writtenBytesPerSecond') }
              ]}
              floor={1024}
              bytes
              format={format.rate}
            />
            <UsagePairCard
              label={tMachine('network')}
              window={window}
              lines={[
                { label: t('received'), metric: 'networkIn', values: valuesOf('receivedBytesPerSecond') },
                { label: t('sent'), metric: 'networkOut', values: valuesOf('sentBytesPerSecond') }
              ]}
              floor={1024}
              bytes
              format={format.rate}
            />
          </div>
          <p className='text-xs text-foreground-muted'>{tMachine('memorySource')}</p>
        </>
      ) : null}
    </UsageHistoryFrame>
  )
}
