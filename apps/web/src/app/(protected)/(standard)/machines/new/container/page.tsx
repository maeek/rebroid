import { redirect } from 'next/navigation'
import { NewWorkspacePage } from '@/features/container-workspaces/create/new-workspace-page'
import {
  readContainerWorkspaceCatalog,
  readContainerWorkspaces,
  readWorkspaceTemplates
} from '@/server/orchestrator/container-workspaces/reads'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { requireFeature } from '@/server/orchestrator/features'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { streamed } from '@/server/streamed'
import { machineKinds } from '@/shared/model/machines/machine-kinds'
import { pageMetadata } from '@/shared/navigation/page-metadata'
import { pagePath } from '@/shared/navigation/path'

export const generateMetadata = pageMetadata('/machines/new/container')

export default async function NewContainerWorkspacePage() {
  await requireFeature('feature.container-workspaces')
  const user = await getCurrentUserContext()
  if (!machineKinds['container-workspace'].mayAdd(user)) redirect(pagePath('/machines'))
  const [templates, workspaces, relayInstalled] = await Promise.all([
    streamed(readOrchestratorPage(readWorkspaceTemplates)),
    streamed(readOrchestratorPage(readContainerWorkspaces)),
    streamed(
      readOrchestratorPage(readContainerWorkspaceCatalog).then(read => (read.ok ? read.data.relayInstalled : null))
    )
  ])
  return (
    <NewWorkspacePage
      templates={templates}
      workspaces={workspaces}
      relayInstalled={relayInstalled}
      userId={user.ownerUserId}
      administrator={user.isPlatformAdmin}
    />
  )
}
