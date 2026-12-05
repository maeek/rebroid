import { requireAdmin } from '@/server/auth/authorization'
import { orchestratorAppCatalogClient } from '@/server/orchestrator/applications/catalog-client'
import { orchestratorDiagnosticsClient } from '@/server/orchestrator/diagnostics/client'
import { loadServiceContainers } from '@/server/orchestrator/platform/service-containers'
import { listOwnerLabels } from '@/server/users/owner-display-names'
import type { OrchestratorHealth } from '@/shared/contracts/diagnostics'

export const loadCastingPageData = async (health: OrchestratorHealth) => {
  await requireAdmin()
  const [sidecarHealth, applications, owners] = await Promise.all([
    orchestratorDiagnosticsClient.displaySidecarHealth(),
    orchestratorAppCatalogClient.listApplicationGallery(),
    listOwnerLabels()
  ])
  const [sessions, containers] = await Promise.all([
    sidecarHealth.ok ? orchestratorDiagnosticsClient.listDisplaySidecarSessions().catch(() => null) : null,
    loadServiceContainers(health, { displayHealth: sidecarHealth })
  ])

  return {
    applications: applications.map(({ id, name, ownerUserId }) => ({ id, name, ownerUserId })),
    owners,
    sessions,
    containerId: containers.display?.id,
    sidecarHealth
  }
}
