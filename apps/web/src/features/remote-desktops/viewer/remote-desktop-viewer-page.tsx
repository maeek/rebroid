import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { TooltipProvider } from '@/components/ui/tooltip'
import { getCurrentUser } from '@/server/auth/authorization'
import { requireFeature } from '@/server/orchestrator/features'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { readRemoteDesktop } from '@/server/orchestrator/remote-desktops/reads'
import { pagePath } from '@/shared/navigation/path'
import { remoteDesktopAbilities } from '@/shared/permissions/remote-desktops'
import { MachineDocumentIdentity } from '@/shared/ui/machine-icon/machine-document-identity'
import { StateView } from '@/shared/ui/state-view'
import { isRemoteDesktopProtocol } from '../protocol'
import { RemoteDesktopViewer } from './remote-desktop-viewer'

/** The full-page screen of one remote desktop. It sits outside the shell chrome, like the console of a machine. */
export const RemoteDesktopViewerPage = async ({ params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params
  const user = await getCurrentUser()
  await requireFeature('feature.remote-desktops')
  if (!remoteDesktopAbilities(user.effectivePermissions, user.isPlatformAdmin).open) notFound()

  const read = await readOrchestratorPage(() => readRemoteDesktop(id), { allowMissing: true })
  if (!read.ok && read.failure.kind === 'missing') notFound()
  if (read.ok && !isRemoteDesktopProtocol(read.data.protocol)) notFound()
  if (!read.ok) {
    const t = await getTranslations('shell.pageStates')
    return (
      <main className='flex min-h-dvh items-center justify-center overflow-hidden bg-black p-6'>
        <StateView
          scope='immersive'
          kind='unavailable'
          title={t('viewerErrorTitle')}
          description={t('viewerErrorDescription')}
          requestId={read.failure.requestId}
          actions={[{ label: t('backToDevices'), href: pagePath('/machines'), variant: 'ghost' }]}
        />
      </main>
    )
  }

  return (
    <main className='flex h-dvh flex-col overflow-hidden bg-background'>
      <MachineDocumentIdentity
        title={read.data.name}
        icon='desktop'
      />
      <TooltipProvider>
        <RemoteDesktopViewer desktop={read.data} />
      </TooltipProvider>
    </main>
  )
}
