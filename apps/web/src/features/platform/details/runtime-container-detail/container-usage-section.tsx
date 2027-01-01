'use client'

import { useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { getBff } from '@/lib/http/bff'
import { LiveResourcesSection } from '@/shared/ui/platform/live-resources/live-resources-section'
import {
  historyWindowOf,
  UsageCard,
  UsagePairCard,
  useUsageFormats
} from '@/shared/ui/platform/usage-history/usage-cards'
import { UsageHistoryFrame } from '@/shared/ui/platform/usage-history/usage-history-frame'
import { UsageRangeSwitch, type UsageView } from '@/shared/ui/platform/usage-history/usage-range-switch'
import { useUsageHistory } from '@/shared/ui/platform/usage-history/use-usage-history'
import type { ContainerMetrics, MetricRange } from '@/shared/contracts/metrics'
import type { DockerResourceRef, PlatformContainerStats } from '@/shared/contracts/platform'

const nothing: number[] = []

/** Where the measurements of a container are. */
const storedUsageOf = ({ hostId, id }: DockerResourceRef) => ({
  path: `/api/bff/platform/containers/${encodeURIComponent(id)}/metrics`,
  query: { host: hostId }
})

const ContainerUsageHistory = ({
  container,
  range,
  switcher
}: {
  container: DockerResourceRef
  range: MetricRange
  switcher: ReactNode
}) => {
  const t = useTranslations('sharedUi.usageHistory')
  const format = useUsageFormats()
  const { path, query } = storedUsageOf(container)
  const { data, error } = useUsageHistory<ContainerMetrics>(path, range, { query })
  const window = historyWindowOf(data)
  const valuesOf = (name: keyof ContainerMetrics['history']) => data?.history[name] ?? nothing
  const memoryLimit = valuesOf('memoryLimitBytes').findLast(value => value !== null)

  return (
    <UsageHistoryFrame
      title={t('title')}
      history={data}
      switcher={switcher}
      notice={data && !data.at.length ? t('noneInRange') : null}
      error={error}
    >
      <div className='grid min-w-0 gap-3 md:grid-cols-2'>
        <UsageCard
          label={t('cpu')}
          metric='cpu'
          window={window}
          values={valuesOf('cpuPercent')}
          floor={5}
          format={format.percent}
        />
        <UsageCard
          label={t('memory')}
          metric='memory'
          window={window}
          values={valuesOf('memoryBytes')}
          floor={1024 ** 2}
          bytes
          format={format.bytes}
          detail={memoryLimit ? t('of', { total: format.bytes(memoryLimit) }) : null}
        />
        <UsagePairCard
          label={t('network')}
          window={window}
          lines={[
            { label: t('received'), metric: 'networkIn', values: valuesOf('receivedBytesPerSecond') },
            { label: t('sent'), metric: 'networkOut', values: valuesOf('sentBytesPerSecond') }
          ]}
          floor={1024}
          bytes
          format={format.rate}
        />
        <UsagePairCard
          label={t('blockIo')}
          window={window}
          lines={[
            { label: t('read'), metric: 'disk', values: valuesOf('readBytesPerSecond') },
            { label: t('written'), metric: 'diskWrite', values: valuesOf('writtenBytesPerSecond') }
          ]}
          floor={1024}
          bytes
          format={format.rate}
        />
      </div>
    </UsageHistoryFrame>
  )
}

/** What a container uses now, or used before. A stopped one has only its past. */
export const ContainerUsageSection = ({ container, running }: { container: DockerResourceRef; running: boolean }) => {
  const [chosen, setChosen] = useState<UsageView>(running ? 'live' : '1h')
  const view = chosen === 'live' && !running ? '1h' : chosen
  const switcher = (
    <UsageRangeSwitch
      value={view}
      live={running}
      onValueChange={setChosen}
    />
  )
  if (view !== 'live')
    return (
      <ContainerUsageHistory
        container={container}
        range={view}
        switcher={switcher}
      />
    )
  return (
    <LiveResourcesSection
      queryKey={['orchestrator', 'containers', container.hostId, container.id, 'stats']}
      readStats={signal =>
        getBff<PlatformContainerStats>(
          `/api/bff/platform/containers/${encodeURIComponent(container.id)}/stats?host=${encodeURIComponent(container.hostId)}`,
          signal
        )
      }
      stored={storedUsageOf(container)}
      switcher={switcher}
    />
  )
}
