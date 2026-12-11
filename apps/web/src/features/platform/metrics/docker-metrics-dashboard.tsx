'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { usePollingQuery } from '@/hooks/use-polling-query'
import { useValueChange } from '@/hooks/use-value-change'
import { getBff } from '@/lib/http/bff'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { DetailFields } from '@/shared/ui/detail-fields'
import { MetricsChart } from './docker-metrics-chart'
import { formatDuration } from './docker-metrics-format'
import { LoadGauge, TotalsStrip } from './docker-metrics-gauges'
import { appendDockerMetricsHistory, type HistorySample } from './docker-metrics-history'
import { OperationsTable, RecentDockerOperations } from './docker-metrics-tables'
import type { DockerMetricsSnapshot } from '@/shared/contracts/diagnostics'

const loadDockerMetrics = () => getBff<DockerMetricsSnapshot>('/api/bff/platform/docker-metrics')

export function DockerMetricsDashboard({
  refreshKey = 0,
  onRefreshComplete,
  limits
}: {
  refreshKey?: number
  onRefreshComplete?: (succeeded: boolean) => void
  limits?: ReactNode
} = {}) {
  const lastRefreshKey = useRef(refreshKey)
  const { data, error, isLoading, isValidating, mutate } = usePollingQuery<DockerMetricsSnapshot>(
    'orchestrator:docker-metrics',
    loadDockerMetrics,
    { intervalMs: 5000 }
  )
  const [history, setHistory] = useState<HistorySample[]>(() => (data ? appendDockerMetricsHistory([], data) : []))
  useValueChange([data], () => {
    if (data) setHistory(current => appendDockerMetricsHistory(current, data))
  })

  useEffect(() => {
    if (refreshKey !== lastRefreshKey.current) {
      lastRefreshKey.current = refreshKey
      void mutate({ throwOnError: true }).then(
        () => onRefreshComplete?.(true),
        () => onRefreshComplete?.(false)
      )
    }
  }, [mutate, onRefreshComplete, refreshKey])

  if (isLoading)
    return (
      <DockerMetricsContent
        data={null}
        history={history}
        loading
        limits={limits}
      />
    )
  const refreshNotice =
    error || !data ? (
      <Notice
        tone={data ? 'warning' : 'danger'}
        title={data ? 'Docker metrics could not be refreshed' : 'Docker metrics unavailable'}
        description={
          data ? 'Showing the last successful snapshot.' : 'The orchestrator metrics snapshot could not be loaded.'
        }
        actions={
          <MutationButton
            type='button'
            variant='ghost'
            pending={isValidating}
            pendingLabel='Retrying…'
            onClick={() => void mutate()}
          >
            Try again
          </MutationButton>
        }
      />
    ) : null

  return data ? (
    <div className='flex min-w-0 flex-col gap-4'>
      {refreshNotice}
      <DockerMetricsContent
        data={data}
        history={history}
        limits={limits}
      />
    </div>
  ) : (
    <div className='flex min-w-0 flex-col gap-4'>
      {refreshNotice}
      {limits}
    </div>
  )
}

export const DockerMetricsContent = ({
  data,
  history,
  loading = false,
  limits
}: {
  data: DockerMetricsSnapshot | null
  history: HistorySample[]
  loading?: boolean
  /** The operation limits panel, shown beside the connection details. */
  limits?: ReactNode
}) => {
  const queued = data ? data.queued.read + data.queued.mutation + data.queued.long : undefined
  return (
    <section
      aria-label='Docker activity'
      className='flex w-full min-w-0 flex-col gap-4'
      aria-busy={loading}
    >
      {data ? (
        <p className='flex flex-wrap items-center gap-x-1 text-xs text-foreground-muted'>
          Updated{' '}
          <DateTimeValue
            value={data.collectedAt}
            compact
            showSeconds
          />
          <span aria-hidden='true'>·</span> refreshes every 5 seconds
        </p>
      ) : (
        <Skeleton className='h-4 w-48' />
      )}
      <div
        role='region'
        aria-label='Right now'
        className='grid min-w-0 grid-cols-2 gap-3 lg:grid-cols-4'
      >
        <LoadGauge
          label='Reads'
          value={data?.inFlight.read}
          limit={data?.limits.maxConcurrentReads}
          hint='In flight, of the concurrent limit'
          loading={loading}
        />
        <LoadGauge
          label='Long operations'
          value={data?.inFlight.long}
          limit={data?.limits.maxConcurrentLongOperations}
          hint='Image pulls, builds and similar'
          loading={loading}
        />
        <LoadGauge
          label='Changes'
          value={data?.inFlight.mutation}
          hint='Creates, starts, stops in flight'
          loading={loading}
        />
        <LoadGauge
          label='Queued'
          value={queued}
          hint={queued ? 'Waiting for a free slot' : 'Nothing waiting'}
          loading={loading}
          warn={Boolean(queued)}
        />
      </div>
      <TotalsStrip
        data={data}
        loading={loading}
      />
      <div className='grid grid-cols-1 gap-4 xl:grid-cols-2'>
        <MetricsChart
          loading={loading}
          title='Load'
          description='Docker calls in flight and waiting, sampled every 5 seconds.'
          data={history}
          keys={['read', 'mutation', 'long', 'queued']}
          idleLabel='Idle'
        />
        <MetricsChart
          loading={loading}
          title='Problems'
          description='Errors, timeouts, retries and slow calls in each 5-second sample.'
          data={history}
          keys={['errors', 'timeouts', 'retries', 'slow']}
          idleLabel='No problems'
          intervalCounts
        />
      </div>
      <RecentDockerOperations
        data={data}
        loading={loading}
      />
      <OperationsTable
        data={data}
        loading={loading}
      />
      <div className='grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-2'>
        <Section
          surface='panel'
          title='Connection'
          description='How the orchestrator reaches Docker. Set by your deployment.'
        >
          <DetailFields
            loading={loading}
            fields={[
              { label: 'Transport', value: data?.transport },
              {
                label: 'Request timeout',
                value: data ? formatDuration(data.limits.remoteRequestTimeoutMs) : null
              },
              ...(loading || data?.transport === 'local-socket'
                ? [
                    {
                      label: 'Socket path',
                      value: data?.socketPath,
                      code: true,
                      fullWidth: true,
                      copyValue: data?.socketPath ?? undefined
                    }
                  ]
                : [])
            ]}
          />
        </Section>
        {limits}
      </div>
    </section>
  )
}
