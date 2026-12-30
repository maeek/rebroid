import 'server-only'
import { getOrchestratorHealthSummaryAction } from '@/server/orchestrator/diagnostics/actions'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { readDockerHostList } from '@/server/orchestrator/platform/docker-hosts'
import { streamed } from '@/server/streamed'

export const loadDockerOverviewPageData = async () => {
  const [health, hosts] = await Promise.all([
    streamed(readOrchestratorPage(getOrchestratorHealthSummaryAction)),
    // The rest of the page is about Rebroid's own engine and shows without the list.
    streamed(readDockerHostList().catch(() => null))
  ])
  return { health, hosts }
}
