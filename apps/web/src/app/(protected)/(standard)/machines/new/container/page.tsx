import { redirect } from 'next/navigation'
import { NewWorkspacePage, NewWorkspacePageFailure } from '@/features/container-workspaces/create/new-workspace-page'
import { readContainerWorkspaceCatalog } from '@/server/orchestrator/container-workspaces/reads'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { requireFeature } from '@/server/orchestrator/features'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { machineKinds } from '@/shared/model/machines/machine-kinds'
import { pageMetadata } from '@/shared/navigation/page-metadata'
import { pagePath } from '@/shared/navigation/path'

export const generateMetadata = pageMetadata('/machines/new/container')

export default async function NewContainerWorkspacePage() {
  await requireFeature('feature.container-workspaces')
  if (!machineKinds['container-workspace'].mayAdd(await getCurrentUserContext())) redirect(pagePath('/machines'))
  const read = await readOrchestratorPage(readContainerWorkspaceCatalog)
  return read.ok ? (
    <NewWorkspacePage catalog={read.data} />
  ) : (
    <NewWorkspacePageFailure requestId={read.failure.requestId} />
  )
}
