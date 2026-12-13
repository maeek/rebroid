import { requireAdmin } from '@/server/auth/authorization'
import { orchestratorEgressGatewaysClient } from '@/server/orchestrator/egress-gateways/client'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'

export const loadEgressGatewaysPageData = async () => {
  await requireAdmin()
  const list = await readOrchestratorPage(() => orchestratorEgressGatewaysClient.list())
  return list.ok ? { initialList: list.data } : { requestId: list.failure.requestId }
}
