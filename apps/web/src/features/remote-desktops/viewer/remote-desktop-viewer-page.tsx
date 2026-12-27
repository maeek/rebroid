import { notFound } from 'next/navigation'
import { TooltipProvider } from '@/components/ui/tooltip'
import { getCurrentUser } from '@/server/auth/authorization'
import { requireFeature } from '@/server/orchestrator/features'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { readRemoteDesktop } from '@/server/orchestrator/remote-desktops/reads'
import { isRemoteDesktopProtocol, remoteDesktopHref } from '@/shared/model/machines/remote-desktop'
import { remoteDesktopAbilities } from '@/shared/permissions/remote-desktops'
import { ViewerWindow } from '@/shared/ui/device-page/viewer-window'
import { ViewerWindowFailure } from '@/shared/ui/device-page/viewer-window-states'
import { MachineDocumentIdentity } from '@/shared/ui/machine-icon/machine-document-identity'
import { RemoteDesktopViewer } from './remote-desktop-viewer'

/** The full-page screen of one remote desktop. It sits outside the shell chrome, like the console of a machine. */
export const RemoteDesktopViewerPage = async ({ params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params
  const user = await getCurrentUser()
  await requireFeature('feature.remote-desktops')
  const abilities = remoteDesktopAbilities(user.effectivePermissions, user.isPlatformAdmin)
  if (!abilities.open) notFound()

  const read = await readOrchestratorPage(() => readRemoteDesktop(id), { allowMissing: true })
  if (!read.ok && read.failure.kind === 'missing') notFound()
  if (read.ok && !isRemoteDesktopProtocol(read.data.protocol)) notFound()
  if (!read.ok) return <ViewerWindowFailure requestId={read.failure.requestId} />

  const { name, color } = read.data
  return (
    <ViewerWindow
      name={name}
      backHref={remoteDesktopHref(id)}
    >
      <MachineDocumentIdentity
        title={name}
        icon='desktop'
        color={color}
      />
      <TooltipProvider>
        <RemoteDesktopViewer
          desktop={read.data}
          mayChange={abilities.create}
        />
      </TooltipProvider>
    </ViewerWindow>
  )
}
