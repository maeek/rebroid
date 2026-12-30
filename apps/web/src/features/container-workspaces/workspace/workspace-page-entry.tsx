import { Suspense, type ReactNode } from 'react'
import { notFound } from 'next/navigation'
import { mayRunWorkflows } from '@/server/automations/may-run-workflows'
import {
  readContainerWorkspace,
  readContainerWorkspaceCatalog,
  readWorkspaceTemplates
} from '@/server/orchestrator/container-workspaces/reads'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { requireFeature } from '@/server/orchestrator/features'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { streamed } from '@/server/streamed'
import { getOwnerDisplayName, getVisibleOwnerDisplayNames } from '@/server/users/owner-display-names'
import { containerWorkspaceAbilities } from '@/shared/permissions/container-workspaces'
import { canInspectWorkflowRuns, canViewFullWorkflowTrace } from '@/shared/permissions/workflows'
import { PageTop } from '@/shared/ui/page/page-top'
import { WorkspaceFrame } from './workspace-frame'
import { WorkspaceLoading } from './workspace-loading'
import { WorkspacePageFailure } from './workspace-page'
import { WorkspaceRouteSection } from './workspace-section'
import { containerWorkspaceViewsFor } from './workspace-views'
import type { ContainerWorkspaceView } from '@/shared/model/machines/container-workspace'

type WorkspaceRouteParams = Promise<{ id: string }>

/** Reads the workspace with the account's own scope: one it may not see does not exist for it. */
export const WorkspaceFrameContent = async ({
  params,
  children
}: {
  params: WorkspaceRouteParams
  children: ReactNode
}) => {
  await requireFeature('feature.container-workspaces')
  const [{ id }, user] = await Promise.all([params, getCurrentUserContext()])
  const abilities = containerWorkspaceAbilities(user.permissions, user.isPlatformAdmin)
  if (!abilities.view) notFound()
  const [read, catalog, templates, workflows] = await Promise.all([
    readOrchestratorPage(() => readContainerWorkspace(id), { allowMissing: true }),
    streamed(readOrchestratorPage(readContainerWorkspaceCatalog).then(answer => (answer.ok ? answer.data : null))),
    streamed(readOrchestratorPage(readWorkspaceTemplates).then(answer => (answer.ok ? answer.data.templates : null))),
    mayRunWorkflows(user.permissions)
  ])
  if (!read.ok && read.failure.kind === 'missing') notFound()
  if (!read.ok) return <WorkspacePageFailure requestId={read.failure.requestId} />

  const { ownerUserId } = read.data
  const ownerNames = getVisibleOwnerDisplayNames(user, ownerUserId ? [ownerUserId] : [])
  return (
    <WorkspaceFrame
      key={id}
      initial={read.data}
      catalog={catalog}
      templates={templates}
      abilities={abilities}
      owner={user.isPlatformAdmin ? { name: getOwnerDisplayName(ownerNames, ownerUserId) } : undefined}
      workflows={
        workflows
          ? {
              mine: ownerUserId === user.ownerUserId,
              canViewFullTrace: canViewFullWorkflowTrace(user.permissions),
              canTrySteps: canInspectWorkflowRuns(user.permissions)
            }
          : null
      }
    >
      <WorkspaceRouteSection>{children}</WorkspaceRouteSection>
    </WorkspaceFrame>
  )
}

/**
 * The layout of `/machines/containers/<id>`: the screen, heading and sections, read once and kept while the sections
 * change. It awaits nothing before its fallback, so opening a container never holds up the navigation.
 */
export const WorkspaceFrameEntry = ({ params, children }: { params: WorkspaceRouteParams; children: ReactNode }) => (
  <Suspense fallback={<WorkspaceLoading />}>
    <WorkspaceFrameContent params={params}>{children}</WorkspaceFrameContent>
  </Suspense>
)

/** The page of one section, below the frame its layout keeps. The frame draws the section itself. */
export const workspaceSectionPage = (view: ContainerWorkspaceView) => async () => {
  await requireFeature('feature.container-workspaces')
  const user = await getCurrentUserContext()
  const abilities = containerWorkspaceAbilities(user.permissions, user.isPlatformAdmin)
  // A section the account cannot use has no page.
  const workflows = view === 'workflows' && (await mayRunWorkflows(user.permissions))
  if (!abilities.view || !containerWorkspaceViewsFor(abilities, workflows).includes(view)) notFound()
  return <PageTop />
}
