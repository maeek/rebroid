import { redirect } from 'next/navigation'
import { NewWorkspacePage, NewWorkspacePageFailure } from '@/features/container-workspaces/create/new-workspace-page'
import {
  readContainerWorkspaceCatalog,
  readContainerWorkspaces,
  readWorkspaceTemplates
} from '@/server/orchestrator/container-workspaces/reads'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { requireFeature } from '@/server/orchestrator/features'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { machineKinds } from '@/shared/model/machines/machine-kinds'
import { pageMetadata } from '@/shared/navigation/page-metadata'
import { pagePath } from '@/shared/navigation/path'

export const generateMetadata = pageMetadata('/machines/new/container')

export default async function NewContainerWorkspacePage() {
  await requireFeature('feature.container-workspaces')
  const user = await getCurrentUserContext()
  if (!machineKinds['container-workspace'].mayAdd(user)) redirect(pagePath('/machines'))
  const [templates, workspaces, catalog] = await Promise.all([
    readOrchestratorPage(readWorkspaceTemplates),
    readOrchestratorPage(readContainerWorkspaces),
    readOrchestratorPage(readContainerWorkspaceCatalog)
  ])
  if (!templates.ok) return <NewWorkspacePageFailure requestId={templates.failure.requestId} />
  return (
    <NewWorkspacePage
      templates={templates.data}
      workspaces={workspaces.ok ? workspaces.data : null}
      relayInstalled={catalog.ok ? catalog.data.relayInstalled : null}
      userId={user.ownerUserId}
      administrator={user.isPlatformAdmin}
    />
  )
}
