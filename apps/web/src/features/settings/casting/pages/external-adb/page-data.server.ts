import { requireAdmin } from '@/server/auth/authorization'
import { orchestratorDiagnosticsClient } from '@/server/orchestrator/diagnostics/client'
import { externalDeviceClient } from '@/server/orchestrator/external-devices/client'
import { loadServiceContainers } from '@/server/orchestrator/platform/service-containers'
import { listOwnerLabels } from '@/server/users/owner-display-names'
import type { OrchestratorHealth } from '@/shared/contracts/diagnostics'

export const loadExternalAdbPageData = async (healthRequest: Promise<OrchestratorHealth>) => {
  const admin = await requireAdmin()
  const [availability, policy, trustPolicy, rememberedDevices, owners, containers] = await Promise.all([
    externalDeviceClient.availability(),
    externalDeviceClient.tcpPolicy(admin.id),
    externalDeviceClient.trustPolicy(admin.id),
    // The page still works when the list cannot be read; the section says so.
    externalDeviceClient.rememberedDevices(admin.id).catch(() => null),
    listOwnerLabels(),
    healthRequest.then(health => loadServiceContainers(health))
  ])
  const sessions =
    availability.enabled || availability.status === 'feature_disabled'
      ? await orchestratorDiagnosticsClient.listDisplaySidecarSessions('external').catch(() => null)
      : []
  return {
    container: containers.externalAdb,
    availability,
    policy,
    trustPolicy,
    rememberedDevices,
    owners,
    sessions
  }
}
