import 'server-only'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { orchestratorDiagnosticsClient } from '@/server/orchestrator/diagnostics/client'
import { buildResourceLimitBounds } from '@/server/orchestrator/diagnostics/resource-limits'

export const getSystemResources = async (signal?: AbortSignal) => {
  await requireActingAdmin('api')
  return orchestratorDiagnosticsClient.getSystemResources(signal)
}

export const getResourceLimitBounds = async () => {
  const user = await getCurrentUserContext('api')
  const resources = await orchestratorDiagnosticsClient.getSystemResourceCapacity().catch(() => null)
  return buildResourceLimitBounds(resources, user.quotas)
}
