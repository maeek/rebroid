import { cache, Suspense, type ReactNode } from 'react'
import { notFound } from 'next/navigation'
import { loadApplicationActivity } from '@/server/audit/application-activity-query'
import { getCurrentUser } from '@/server/auth/authorization'
import { loadFeatureFlags, requireFeature } from '@/server/orchestrator/features'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { readMachine } from '@/server/orchestrator/virtual-machines/reads'
import { listVirtualMachineAccounts } from '@/server/users/virtual-machine-owners'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { virtualMachineName } from '@/shared/model/machines/machine-list-item'
import {
  virtualMachineViewHref,
  virtualMachineViews,
  type VirtualMachineView
} from '@/shared/model/machines/virtual-machine-links'
import { pagePath } from '@/shared/navigation/path'
import { hasPermission, type PermissionMap } from '@/shared/permissions/permissions'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import { canInspectWorkflowRuns, canViewFullWorkflowTrace } from '@/shared/permissions/workflows'
import { loadMachineHardwareLinks } from '../hardware-links.server'
import { loadMachineXml } from '../machine-xml.server'
import { MachineFrame, MachinePageFailure, MachineSections, MachineTechnicalDetails } from './machine-page-client'
import { MachinePageLoading } from './machine-page-loading'
import type { AuditSearchParams } from '@/shared/contracts/audit'
import type { VirtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import type { Route } from 'next'

type ActivityProps = Awaited<ReturnType<typeof loadApplicationActivity>> & {
  application: { id: string; name: string; href: Route; resourceType: string }
}

const mayRunWorkflows = async (permissions: PermissionMap) =>
  hasPermission(permissions, 'automations:run') && isFeatureEffective(await loadFeatureFlags(), 'feature.workflows')

/**
 * The sections an account may open. XML, Hardware, Health and Recovery need backend details; Snapshots its own
 * permission; Workflows the feature and the permission to run them.
 */
export const machineViewsFor = (
  abilities: VirtualMachineAbilities,
  isAdmin: boolean,
  workflows: boolean
): VirtualMachineView[] =>
  virtualMachineViews.filter(view => {
    if (view === 'console') return abilities.openConsole || abilities.configureConsole
    if (view === 'hardware' || view === 'xml' || view === 'recovery' || view === 'health') {
      return abilities.viewBackendDetails
    }
    if (view === 'snapshots') return abilities.manageSnapshots
    if (view === 'workflows') return workflows
    if (view === 'activity') return isAdmin
    return true
  })

/** One read of the machine per request, shared by its layout and the section below it. */
const readMachinePage = cache(async (hostId: string, uuid: string) =>
  readOrchestratorPage(() => readMachine(hostId, uuid), { allowMissing: true })
)

type MachineRouteParams = Promise<{ hostId: string; uuid: string }>

const FrameContent = async ({ params, children }: { params: MachineRouteParams; children: ReactNode }) => {
  await requireFeature('feature.virtual-machines')
  const [{ hostId, uuid }, user] = await Promise.all([params, getCurrentUser()])
  const abilities = virtualMachineAbilities(user.effectivePermissions, user.isPlatformAdmin)
  if (!abilities.view) notFound()
  const [read, accounts, workflows] = await Promise.all([
    readMachinePage(hostId, uuid),
    user.isPlatformAdmin ? listVirtualMachineAccounts() : undefined,
    mayRunWorkflows(user.effectivePermissions)
  ])
  if (!read.ok && read.failure.kind === 'missing') notFound()
  if (!read.ok)
    return (
      <MachinePageFailure
        hostId={hostId}
        requestId={read.failure.requestId}
      />
    )
  return (
    <MachineFrame
      detail={read.data}
      abilities={abilities}
      views={machineViewsFor(abilities, user.isPlatformAdmin, workflows)}
      isAdmin={user.isPlatformAdmin}
      viewerUserId={user.id}
      accounts={accounts}
      hostHref={user.isPlatformAdmin ? pagePath('/admin/virtual-machines/hosts/[hostId]', { hostId }) : undefined}
    >
      {children}
    </MachineFrame>
  )
}

/**
 * `/machines/vm/<hostId>/<uuid>`'s layout: the console, heading, tabs and live stream, read once and kept while the
 * sections below change. It awaits nothing before its fallback, so opening a machine never holds up the navigation.
 */
export const VirtualMachineFrameEntry = ({ params, children }: { params: MachineRouteParams; children: ReactNode }) => (
  <Suspense fallback={<MachinePageLoading />}>
    <FrameContent params={params}>{children}</FrameContent>
  </Suspense>
)

/** The machine's hardware for a section that needs it, or null when the frame already reports the failure. */
const machineOf = async (hostId: string, uuid: string) => {
  const read = await readMachinePage(hostId, uuid)
  return read.ok ? read.data.machine : null
}

/** Streams in after the overview, which does not wait for the domain XML. */
const TechnicalDetails = async ({ hostId, uuid }: { hostId: string; uuid: string }) => (
  <MachineTechnicalDetails xml={await loadMachineXml(hostId, uuid)} />
)

/** The page of one section, below the frame its layout keeps. */
export const machineSectionPage =
  (view: VirtualMachineView, renderActivity?: (activity: ActivityProps) => ReactNode) =>
  async ({ params, searchParams }: { params: MachineRouteParams; searchParams: Promise<AuditSearchParams> }) => {
    await requireFeature('feature.virtual-machines')
    const [{ hostId, uuid }, search, user] = await Promise.all([params, searchParams, getCurrentUser()])
    const abilities = virtualMachineAbilities(user.effectivePermissions, user.isPlatformAdmin)
    // A section the account cannot use has no page.
    const workflows = view === 'workflows' && (await mayRunWorkflows(user.effectivePermissions))
    if (!abilities.view || !machineViewsFor(abilities, user.isPlatformAdmin, workflows).includes(view)) notFound()

    const administersHardware = user.isPlatformAdmin && (view === 'hardware' || view === 'xml')
    const needsMachine = administersHardware || view === 'activity'
    const [xml, machine, loaded] = await Promise.all([
      // The hardware editor reads platform facts from the XML; XML and Recovery show it.
      view === 'xml' || view === 'recovery' || administersHardware ? loadMachineXml(hostId, uuid) : undefined,
      needsMachine ? machineOf(hostId, uuid) : null,
      view === 'activity' ? loadApplicationActivity(`${hostId}/${uuid}`, search, 'virtual_machine') : undefined
    ])
    const links = machine && administersHardware ? await loadMachineHardwareLinks(machine) : undefined
    let activity: ReactNode
    if (loaded) {
      activity = renderActivity?.({
        ...loaded,
        application: {
          id: `${hostId}/${uuid}`,
          name: machine ? virtualMachineName(machine) : uuid,
          href: virtualMachineViewHref(hostId, uuid, 'activity'),
          resourceType: 'virtual_machine'
        }
      })
    }

    return (
      <MachineSections
        view={view}
        xml={xml}
        links={links}
        activity={activity}
        workflows={{
          canViewFullTrace: canViewFullWorkflowTrace(user.effectivePermissions),
          canTrySteps: canInspectWorkflowRuns(user.effectivePermissions)
        }}
        technical={
          user.isPlatformAdmin && view === 'overview' ? (
            <Suspense fallback={<MachineTechnicalDetails />}>
              <TechnicalDetails
                hostId={hostId}
                uuid={uuid}
              />
            </Suspense>
          ) : undefined
        }
      />
    )
  }
