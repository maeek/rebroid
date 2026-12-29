import { requireAdmin } from '@/server/auth/authorization'
import { orchestratorAppCatalogClient } from '@/server/orchestrator/applications/catalog-client'
import { orchestratorDiagnosticsClient } from '@/server/orchestrator/diagnostics/client'
import { loadServiceContainers } from '@/server/orchestrator/platform/service-containers'
import { listOwnerLabels } from '@/server/users/owner-display-names'
import type { OrchestratorHealth } from '@/shared/contracts/diagnostics'

export const loadCastingPageData = async (healthRequest: Promise<OrchestratorHealth>) => {
  await requireAdmin()
  const sidecarHealthRequest = orchestratorDiagnosticsClient.displaySidecarHealth()
  // Every read starts together; only the session list waits for the sidecar to report healthy.
  const [sidecarHealth, applications, owners, sessions, containers] = await Promise.all([
    sidecarHealthRequest,
    orchestratorAppCatalogClient.listApplicationGallery(),
    listOwnerLabels(),
    sidecarHealthRequest.then(
      ({ ok }) => (ok ? orchestratorDiagnosticsClient.listDisplaySidecarSessions().catch(() => null) : null),
      () => null
    ),
    healthRequest.then(health => loadServiceContainers(health, { displayHealth: sidecarHealthRequest }))
  ])

  return {
    applications: applications.map(({ id, name, ownerUserId }) => ({ id, name, ownerUserId })),
    owners,
    sessions,
    containerId: containers.display?.id,
    sidecarHealth
  }
}
