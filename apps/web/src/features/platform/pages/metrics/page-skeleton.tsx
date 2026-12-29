import { defaultMetricSampleSeconds, metricRetentionDays } from '@rebroid/core/contracts/metric-values'
import { MetricsPageClient } from './page-client'

export const MetricsPageSkeleton = () => (
  <MetricsPageClient
    initialSettings={{
      keepHistory: true,
      sampleSeconds: defaultMetricSampleSeconds,
      retentionDays: metricRetentionDays.default,
      hostsBehind: []
    }}
    loading
  />
)
