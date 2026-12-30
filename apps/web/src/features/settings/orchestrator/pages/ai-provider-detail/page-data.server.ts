import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { loadEndpointContainerId } from '@/server/orchestrator/platform/service-containers'
import { listAutomationAiProvidersAction } from '@/server/orchestrator/settings/actions'
import { streamed } from '@/server/streamed'
import type { OrchestratorHealth } from '@/shared/contracts/diagnostics'

export const getAiProviderDetailPageData = async (providerId: string, health: Promise<OrchestratorHealth>) => {
  const providers = await listAutomationAiProvidersAction()
  const provider = providers.find(item => item.id === decodeURIComponent(providerId))

  return {
    provider,
    // Only a link, and the container engine may take its time.
    containerId: await streamed(
      readOrchestratorPage(async () => provider && loadEndpointContainerId(await health, provider.baseUrl)).then(
        read => (read.ok ? read.data : undefined)
      )
    )
  }
}
