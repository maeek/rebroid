import { requireAdmin } from '@/server/auth/authorization'
import { orchestratorEgressGatewaysClient } from '@/server/orchestrator/egress-gateways/client'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { streamed } from '@/server/streamed'

export const loadEgressGatewaysPageData = async () => {
  const user = await requireAdmin()
  return {
    source: await streamed(readOrchestratorPage(() => orchestratorEgressGatewaysClient.list())),
    // Runtime container pages are for platform administrators too.
    canViewContainers: user.isPlatformAdmin
  }
}
