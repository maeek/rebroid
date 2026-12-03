import { requireAdmin } from '@/server/auth/authorization'
import { orchestratorDiagnosticsClient } from '@/server/orchestrator/diagnostics/client'
import { externalDeviceClient } from '@/server/orchestrator/external-devices/client'
import { listOwnerLabels } from '@/server/users/owner-display-names'

export const loadExternalAdbPageData = async () => {
  const admin = await requireAdmin()
  const [availability, policy, owners] = await Promise.all([
    externalDeviceClient.availability(),
    externalDeviceClient.tcpPolicy(admin.id),
    listOwnerLabels()
  ])
  const sessions =
    availability.enabled || availability.status === 'feature_disabled'
      ? await orchestratorDiagnosticsClient.listDisplaySidecarSessions('external').catch(() => null)
      : []
  return {
    availability,
    policy,
    owners,
    sessions
  }
}
