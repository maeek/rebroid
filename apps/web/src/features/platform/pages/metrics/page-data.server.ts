import { requireAdmin } from '@/server/auth/authorization'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { readMetricSettings } from '@/server/platform/metric-settings'

export const getMetricsPageData = async () => {
  await requireAdmin()
  return readOrchestratorPage(readMetricSettings)
}
