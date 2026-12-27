import { notFound } from 'next/navigation'
import { TooltipProvider } from '@/components/ui/tooltip'
import { getCurrentUser } from '@/server/auth/authorization'
import { readContainerWorkspace, readWorkspaceTemplates } from '@/server/orchestrator/container-workspaces/reads'
import { requireFeature } from '@/server/orchestrator/features'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { containerWorkspaceHref } from '@/shared/model/machines/container-workspace'
import { containerWorkspaceAbilities } from '@/shared/permissions/container-workspaces'
import { ViewerWindow } from '@/shared/ui/device-page/viewer-window'
import { ViewerWindowFailure } from '@/shared/ui/device-page/viewer-window-states'
import { MachineDocumentIdentity } from '@/shared/ui/machine-icon/machine-document-identity'
import { WorkspaceViewer } from './workspace-viewer'

/** The full-page screen of one container. It sits outside the shell chrome, like the console of a machine. */
export const WorkspaceViewerPage = async ({ params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params
  const user = await getCurrentUser()
  await requireFeature('feature.container-workspaces')
  const abilities = containerWorkspaceAbilities(user.effectivePermissions, user.isPlatformAdmin)
  if (!abilities.open) notFound()

  const [read, templates] = await Promise.all([
    readOrchestratorPage(() => readContainerWorkspace(id), { allowMissing: true }),
    readOrchestratorPage(readWorkspaceTemplates)
  ])
  if (!read.ok && read.failure.kind === 'missing') notFound()
  if (!read.ok) return <ViewerWindowFailure requestId={read.failure.requestId} />

  const { name, color } = read.data
  return (
    <ViewerWindow
      name={name}
      backHref={containerWorkspaceHref(id)}
    >
      <MachineDocumentIdentity
        title={name}
        icon='docker'
        color={color}
      />
      <TooltipProvider>
        <WorkspaceViewer
          initial={read.data}
          templates={templates.ok ? templates.data.templates : null}
          abilities={abilities}
          administrator={user.isPlatformAdmin}
        />
      </TooltipProvider>
    </ViewerWindow>
  )
}
