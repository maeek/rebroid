import { getOrchestratorHealthSummaryAction } from '@/server/orchestrator/diagnostics/actions'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { readDockerHostList } from '@/server/orchestrator/platform/docker-hosts'

export const loadDockerOverviewPageData = async () => {
  const [health, hosts] = await Promise.all([
    readOrchestratorPage(getOrchestratorHealthSummaryAction),
    // The rest of the page is about Rebroid's own engine and shows without the list.
    readDockerHostList().catch(() => [])
  ])

  return {
    initialHealth: health.ok ? health.data : null,
    hosts,
    requestId: health.ok ? undefined : health.failure.requestId
  }
}
