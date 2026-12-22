'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { IconPlugConnected } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { Skeleton } from '@/components/ui/skeleton'
import { usePollingQuery } from '@/hooks/use-polling-query'
import { useValueChange } from '@/hooks/use-value-change'
import { getBff } from '@/lib/http/bff'
import { useFormatters } from '@/lib/use-formatters'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { ServiceSummarySection } from '@/shared/ui/platform/service-summary-section'
import { SettingsSections } from '@/shared/ui/settings/settings-layout'
import { MetricsChart } from './docker-metrics-chart'
import { metricsDurationOptions } from './docker-metrics-format'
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
  const t = useTranslations('platformMetrics.refresh')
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
        title={data ? t('staleTitle') : t('unavailableTitle')}
        description={data ? t('staleDescription') : t('unavailableDescription')}
        retry={{ pending: isValidating, onRetry: () => void mutate() }}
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
  const t = useTranslations('platformMetrics')
  const formatters = useFormatters()
  const queued = data ? data.queued.read + data.queued.mutation + data.queued.long : undefined
  return (
    <section
      aria-label={t('activityLabel')}
      className='flex w-full min-w-0 flex-col gap-4'
      aria-busy={loading}
    >
      {data ? (
        <p className='flex flex-wrap items-center gap-x-1 text-xs text-foreground-muted'>
          {t.rich('updated', {
            time: () => (
              <DateTimeValue
                value={data.collectedAt}
                compact
                showSeconds
              />
            ),
            separator: chunks => <span aria-hidden='true'>{chunks}</span>
          })}
        </p>
      ) : (
        <Skeleton className='h-4 w-48' />
      )}
      <div
        role='region'
        aria-label={t('gauges.regionLabel')}
        className='grid min-w-0 grid-cols-2 gap-3 lg:grid-cols-4'
      >
        <LoadGauge
          label={t('chart.series.read')}
          value={data?.inFlight.read}
          limit={data?.limits.maxConcurrentReads}
          hint={t('gauges.readsHint')}
          loading={loading}
        />
        <LoadGauge
          label={t('chart.series.long')}
          value={data?.inFlight.long}
          limit={data?.limits.maxConcurrentLongOperations}
          hint={t('gauges.longHint')}
          loading={loading}
        />
        <LoadGauge
          label={t('chart.series.mutation')}
          value={data?.inFlight.mutation}
          hint={t('gauges.mutationHint')}
          loading={loading}
        />
        <LoadGauge
          label={t('chart.series.queued')}
          value={queued}
          hint={queued ? t('gauges.queuedHint') : t('gauges.nothingQueued')}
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
          title={t('load.title')}
          description={t('load.description')}
          data={history}
          keys={['read', 'mutation', 'long', 'queued']}
          idleLabel={t('load.idle')}
        />
        <MetricsChart
          loading={loading}
          title={t('problemsChart.title')}
          description={t('problemsChart.description')}
          data={history}
          keys={['errors', 'timeouts', 'retries', 'slow']}
          idleLabel={t('problemsChart.idle')}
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
      <SettingsSections className='mt-4'>
        <ServiceSummarySection
          icon={<IconPlugConnected />}
          title={t('connection.title')}
          description={t('connection.description')}
          loading={loading}
          facts={[
            { label: t('connection.transport'), value: data?.transport },
            {
              label: t('connection.requestTimeout'),
              value: data ? formatters.duration(data.limits.remoteRequestTimeoutMs, metricsDurationOptions) : null
            },
            ...(loading || data?.transport === 'local-socket'
              ? [
                  {
                    label: t('connection.socketPath'),
                    value: data?.socketPath,
                    code: true,
                    fullWidth: true,
                    copyValue: data?.socketPath ?? undefined
                  }
                ]
              : [])
          ]}
        />
        {limits}
      </SettingsSections>
    </section>
  )
}
