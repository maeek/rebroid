'use client'

import { useEffect, useRef } from 'react'
import { IconBox, IconCpu, IconDeviceSdCard } from '@tabler/icons-react'
import { Notice } from '@/components/ui/notice'
import { Skeleton } from '@/components/ui/skeleton'
import { getDisplayErrorMessage } from '@/lib/error-utils'
import { formatDateLocale } from '@/lib/format'
import { managedContainerStats } from '@/shared/model/platform/managed-container-stats'
import { useSystemResources } from '@/shared/model/platform/use-system-resources'

export const PlatformQuickGlanceSection = ({
  refreshKey = 0,
  onRefreshComplete
}: {
  refreshKey?: number
  onRefreshComplete?: (succeeded: boolean) => void
}) => {
  const { data: resources, error: caughtError, mutate: refresh } = useSystemResources()
  const lastRefreshKey = useRef(0)
  const error = caughtError ? getDisplayErrorMessage(caughtError, 'Could not load orchestrator resources.') : null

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
  if (error && !resources) {
    return (
      <Notice
        tone='warning'
        title='Capacity unavailable'
        description='Refresh Overview to load capacity.'
        details={error}
      />
    )
  }

  const stats = managedContainerStats(resources)

  let samplingNote = 'Container stats refresh on demand and may reuse a recent sample.'
  if (resources?.containersRunning === 0) samplingNote = 'No managed containers are running.'
  if (stats.coverage) samplingNote = `${stats.coverage}.`
  return (
    <>
      {error ? (
        <Notice
          tone='warning'
          title='Capacity could not be refreshed'
          details={error}
          description='Showing the last collected values. Refresh Overview to try again.'
        />
      ) : null}
      <dl className='divide-y divide-surface-border/65 border-y border-surface-border/65'>
        {[
          {
            label: 'Running containers',
            icon: IconBox,
            value: resources ? `${resources.containersRunning}/${resources.containersTotal}` : ''
          },
          { label: 'Managed container CPU', icon: IconCpu, value: stats.cpu },
          { label: 'Managed container memory', icon: IconDeviceSdCard, value: stats.memory }
        ].map(({ label, icon: Icon, value }) => (
          <div
            key={label}
            className='grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 py-3'
          >
            <dt className='flex min-w-0 items-center gap-2 text-sm'>
              <Icon
                aria-hidden
                className='size-4 shrink-0 text-foreground-muted'
              />
              {label}
            </dt>
            <dd className='text-right text-base font-medium tabular-nums'>
              {loading ? <Skeleton className='h-5 w-12' /> : value}
            </dd>
          </div>
        ))}
      </dl>
      <div className='text-xs text-foreground-muted'>
        {loading ? <Skeleton className='h-4 w-44' /> : samplingNote}
        {resources?.containerStatsCollectedAt
          ? ` Last sample: ${formatDateLocale(resources.containerStatsCollectedAt)}`
          : ''}
      </div>
    </>
  )
}
