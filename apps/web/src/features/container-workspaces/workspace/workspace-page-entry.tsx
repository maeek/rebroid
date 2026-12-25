import { notFound } from 'next/navigation'
import {
  readContainerWorkspace,
  readContainerWorkspaceCatalog,
  readWorkspaceTemplates
} from '@/server/orchestrator/container-workspaces/reads'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { requireFeature } from '@/server/orchestrator/features'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { getOwnerDisplayName, getVisibleOwnerDisplayNames } from '@/server/users/owner-display-names'
import { containerWorkspaceAbilities } from '@/shared/permissions/container-workspaces'
import { WorkspacePage, WorkspacePageFailure } from './workspace-page'

/** Reads the workspace with the account's own scope: one it may not see does not exist for it. */
export const WorkspacePageEntry = async ({ params }: { params: Promise<{ id: string }> }) => {
  await requireFeature('feature.container-workspaces')
  const [{ id }, user] = await Promise.all([params, getCurrentUserContext()])
  const abilities = containerWorkspaceAbilities(user.permissions, user.isPlatformAdmin)
  if (!abilities.view) notFound()
  const [read, catalog, templates] = await Promise.all([
    readOrchestratorPage(() => readContainerWorkspace(id), { allowMissing: true }),
    readOrchestratorPage(readContainerWorkspaceCatalog),
    readOrchestratorPage(readWorkspaceTemplates)
  ])
  if (!read.ok && read.failure.kind === 'missing') notFound()
  if (!read.ok) return <WorkspacePageFailure requestId={read.failure.requestId} />

  const { ownerUserId } = read.data
  const ownerNames = getVisibleOwnerDisplayNames(user, ownerUserId ? [ownerUserId] : [])
  return (
    <WorkspacePage
      key={id}
      initial={read.data}
      catalog={catalog.ok ? catalog.data : null}
      templates={templates.ok ? templates.data.templates : null}
      abilities={abilities}
      owner={user.isPlatformAdmin ? { name: getOwnerDisplayName(ownerNames, ownerUserId) } : undefined}
    />
  )
}
