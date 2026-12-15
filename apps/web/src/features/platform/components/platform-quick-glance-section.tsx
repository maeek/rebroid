'use client'

import { useEffect, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { Skeleton } from '@/components/ui/skeleton'
import { managedContainerStats } from '@/features/platform/system/managed-container-stats'
import { useSystemResources } from '@/features/platform/system/use-system-resources'
import { useFailureText } from '@/hooks/use-failure-text'
import { useFormatters } from '@/lib/use-formatters'
import { cn } from '@/lib/utils'

export const PlatformQuickGlanceSection = ({
  refreshKey = 0,
  onRefreshComplete
}: {
  refreshKey?: number
  onRefreshComplete?: (succeeded: boolean) => void
}) => {
  const t = useTranslations('platform.overview.capacity')
  const failureText = useFailureText()
  const { data: resources, error: caughtError, mutate: refresh } = useSystemResources()
  const lastRefreshKey = useRef(0)
  const error = caughtError ? failureText.message(caughtError, t('loadError')) : null

  useEffect(() => {
    if (refreshKey > 0 && refreshKey !== lastRefreshKey.current) {
      lastRefreshKey.current = refreshKey
      void refresh({ throwOnError: true }).then(
        () => onRefreshComplete?.(true),
        () => onRefreshComplete?.(false)
      )
    }
  }, [onRefreshComplete, refresh, refreshKey])

  return (
    <PlatformCapacityContent
      resources={resources}
      error={error}
      loading={!resources && !error}
    />
  )
}

export const PlatformCapacityContent = ({
  resources,
  error = null,
  loading = false
}: {
  resources?: import('@/shared/contracts/system-resources').SystemResources
  error?: string | null
  loading?: boolean
}) => {
  const t = useTranslations('platform.overview.capacity')
  const managedStatsT = useTranslations('platformSystem.managedStats')
  const format = useFormatters()
  if (error && !resources) {
    return (
      <Notice
        tone='warning'
        title={t('unavailable')}
        description={t('loadHint')}
        details={error}
      />
    )
  }

  const stats = managedContainerStats(resources, managedStatsT, format)
  const sampled = resources ? (resources.containerStatsSampled ?? resources.containersRunning) : 0
  const usable = Boolean(resources) && !(resources && resources.containersRunning > 0 && sampled === 0)
  const cores = resources?.hostCpuCores
  const hostMemory = resources?.hostMemoryBytes
  // Docker reports CPU per core, so a full host is 100% times its cores.
  const cpuShare = usable && resources && cores ? resources.managedContainersCpuUsagePercent / (cores * 100) : null
  const memoryShare =
    usable && resources && hostMemory ? resources.managedContainersMemoryUsageBytes / hostMemory : null

  let samplingNote = t('samplingNote')
  if (resources?.containersRunning === 0) samplingNote = t('noneRunning')
  if (stats.coverage) samplingNote = `${stats.coverage}.`
  return (
    <>
      {error ? (
        <Notice
          tone='warning'
          title={t('refreshFailed')}
          details={error}
          description={t('showingLast')}
        />
      ) : null}
      <dl className='grid gap-4'>
        <CapacityMeter
          label={t('cpu')}
          detail={cores ? t('cores', { count: cores }) : undefined}
          value={stats.cpu}
          share={cpuShare}
          loading={loading}
        />
        <CapacityMeter
          label={t('memory')}
          detail={hostMemory ? t('ofMemory', { size: format.bytes(hostMemory) }) : undefined}
          value={stats.memory}
          share={memoryShare}
          loading={loading}
        />
        <div className='flex items-center justify-between gap-3 text-sm'>
          <dt className='text-foreground-muted'>{t('runningContainers')}</dt>
          <dd className='font-medium tabular-nums'>
            {loading || !resources ? (
              <Skeleton className='h-5 w-10' />
            ) : (
              `${format.number(resources.containersRunning)}/${format.number(resources.containersTotal)}`
            )}
          </dd>
        </div>
      </dl>
      <div className='text-xs text-foreground-muted'>
        {loading ? <Skeleton className='h-4 w-44' /> : samplingNote}
        {resources?.containerStatsCollectedAt
          ? ` ${t('lastSample', { time: format.dateTime(resources.containerStatsCollectedAt) })}`
          : ''}
      </div>
    </>
  )
}

const meterTone = (percent: number) => {
  if (percent >= 90) return 'bg-danger'
  if (percent >= 75) return 'bg-warning'
  return 'bg-primary'
}

const CapacityMeter = ({
  label,
  detail,
  value,
  share,
  loading
}: {
  label: string
  detail?: string
  value: string
  share: number | null
  loading: boolean
}) => {
  const percent = share === null ? null : Math.min(100, Math.max(share * 100, share > 0 ? 2 : 0))
  return (
    <div className='grid gap-2'>
      <div className='flex items-baseline justify-between gap-3 text-sm'>
        <dt className='text-foreground-muted'>
          {label}
          {detail ? <span className='text-xs'>{` · ${detail}`}</span> : null}
        </dt>
        <dd className='font-medium tabular-nums'>{loading ? <Skeleton className='h-5 w-12' /> : value}</dd>
      </div>
      <div
        aria-hidden
        className='h-1.5 overflow-hidden rounded-full bg-surface-band'
      >
        {percent !== null && !loading ? (
          <div
            className={cn(
              'h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none',
              meterTone(percent)
            )}
            style={{ width: `${percent}%` }}
          />
        ) : null}
      </div>
    </div>
  )
}
