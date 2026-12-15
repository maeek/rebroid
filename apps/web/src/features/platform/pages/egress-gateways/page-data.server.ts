import { requireAdmin } from '@/server/auth/authorization'
import { orchestratorEgressGatewaysClient } from '@/server/orchestrator/egress-gateways/client'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'

export const loadEgressGatewaysPageData = async () => {
  const user = await requireAdmin()
  // Runtime container pages are for platform administrators too.
  const canViewContainers = user.isPlatformAdmin
  const list = await readOrchestratorPage(() => orchestratorEgressGatewaysClient.list())
  return list.ok
    ? { initialList: list.data, canViewContainers }
    : { requestId: list.failure.requestId, canViewContainers }
}
