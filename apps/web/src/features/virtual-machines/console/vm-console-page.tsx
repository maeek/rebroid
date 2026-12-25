import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { TooltipProvider } from '@/components/ui/tooltip'
import { getCurrentUser } from '@/server/auth/authorization'
import { requireFeature } from '@/server/orchestrator/features'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { loadConnectionAccess } from '@/server/orchestrator/virtual-machines/connection-access'
import { readMachine } from '@/server/orchestrator/virtual-machines/reads'
import { pagePath } from '@/shared/navigation/path'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import { MachineDocumentIdentity } from '@/shared/ui/machine-icon/machine-document-identity'
import { StateView } from '@/shared/ui/state-view'
import { machineViewsFor, machineWorkflowsHref } from '../machine/machine-views'
import { mayRunWorkflows } from '../machine/machine-views.server'
import { VmConsole } from './vm-console'

/** The full-page console of one virtual machine. It sits outside the shell chrome, like the device viewer. */
export const VmConsolePage = async ({ params }: { params: Promise<{ hostId: string; uuid: string }> }) => {
  const { hostId, uuid } = await params
  const user = await getCurrentUser()
  await requireFeature('feature.virtual-machines')
  const abilities = virtualMachineAbilities(user.effectivePermissions, user.isPlatformAdmin)
  if (!abilities.openConsole) notFound()

  const [read, workflows, connections] = await Promise.all([
    readOrchestratorPage(() => readMachine(hostId, uuid), { allowMissing: true }),
    mayRunWorkflows(user.effectivePermissions),
    loadConnectionAccess(user)
  ])
  if (!read.ok && read.failure.kind === 'missing') notFound()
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

  const { machine } = read.data
  return (
    <main className='flex h-dvh flex-col overflow-hidden bg-background'>
      <MachineDocumentIdentity
        title={(await getTranslations('virtualMachines.console.page'))('title', {
          name: machine.displayName ?? machine.name
        })}
        icon={machine.icon}
      />
      <TooltipProvider>
        <VmConsole
          fill
          hostId={hostId}
          uuid={uuid}
          initial={read.data}
          abilities={abilities}
          hostHref={user.isPlatformAdmin ? pagePath('/admin/virtual-machines/hosts/[hostId]', { hostId }) : undefined}
          workflowsHref={machineWorkflowsHref(machine, machineViewsFor(abilities, user.isPlatformAdmin, workflows), {
            isAdmin: user.isPlatformAdmin,
            userId: user.id
          })}
          canStopWorkflow={user.isPlatformAdmin}
          canSetGuestAddress={user.isPlatformAdmin}
          connections={connections}
          className='min-h-0 flex-1 rounded-none border-0'
        />
      </TooltipProvider>
    </main>
  )
}
