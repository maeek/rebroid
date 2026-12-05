import 'server-only'
import { OrchestratorRequestError } from '../request'
import { orchestratorSettingsClient } from '../settings/client'
import { orchestratorAppCatalogClient } from './catalog-client'
import type { AndroidApplication } from '@/shared/contracts/application'
import type { ApplicationStopImpacts, ProfileStopImpact } from '@/shared/contracts/application-stop-impact'

function profileImpact(app: AndroidApplication, cleanup: boolean | undefined): ProfileStopImpact {
  const pendingReplacement = app.status.recreateRequired && Boolean(app.runtime.containerId)
  if (!pendingReplacement && cleanup !== true) return cleanup === false ? 'runtime-kept' : 'unknown'
  if (app.storage.profileMode === 'temporary') return 'temporary-lost'
  if (app.storage.profileMode === 'persistent') return 'persistent-kept'
  return 'unknown'
}

export async function getApplicationStopImpacts(ownerId: string, ids: string[]): Promise<ApplicationStopImpacts> {
  const selected = new Set(ids)
  const [settings, apps] = await Promise.all([
    orchestratorSettingsClient.getSettings().catch(() => undefined),
    selected.size === 1
      ? orchestratorAppCatalogClient
          .getApplication(ids[0])
          .then(app => [app])
          .catch(error => {
            if (error instanceof OrchestratorRequestError && error.status === 404) return []
            throw error
          })
      : orchestratorAppCatalogClient.listApplications(ownerId)
  ])
  return Object.fromEntries(
    apps
      .filter(app => app.ownerUserId === ownerId && selected.has(app.id))
      .map(app => [app.id, profileImpact(app, settings?.removeRuntimeOnStop)])
  )
}
