import { cache, Suspense, type ReactNode } from 'react'
import { notFound, redirect, unstable_rethrow } from 'next/navigation'
import { loadApplicationActivity } from '@/server/audit/application-activity-query'
import { getCurrentUser } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'
import { requireFeature } from '@/server/orchestrator/features'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { readMachine } from '@/server/orchestrator/virtual-machines/reads'
import { listVirtualMachineAccounts } from '@/server/users/virtual-machine-owners'
import { virtualMachineName } from '@/shared/model/machines/machine-list-item'
import {
  legacyVirtualMachineView,
  virtualMachineQueryView,
  virtualMachineViewHref,
  virtualMachineViews,
  type VirtualMachineView
} from '@/shared/model/machines/virtual-machine-links'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import { loadMachineHardwareLinks } from '../hardware-links.server'
import { loadMachineXml } from '../machine-xml.server'
import { MachineFrame, MachinePageFailure, MachineSections, MachineTechnicalDetails } from './machine-page-client'
import { MachinePageLoading } from './machine-page-loading'
import type { AuditSearchParams } from '@/shared/contracts/audit'
import type { VirtualMachineAbilities } from '@/shared/permissions/virtual-machines'

type ActivityProps = Awaited<ReturnType<typeof loadApplicationActivity>> & {
  application: { id: string; name: string; href: string; resourceType: string }
}

/** The sections an account may open. XML, Devices, Health and Recovery need backend details; Snapshots its own permission. */
export const machineViewsFor = (abilities: VirtualMachineAbilities, isAdmin: boolean): VirtualMachineView[] =>
  virtualMachineViews.filter(view => {
    if (view === 'console') return abilities.openConsole || abilities.configureConsole
    if (view === 'devices' || view === 'xml' || view === 'recovery' || view === 'health') {
      return abilities.viewBackendDetails
    }
    if (view === 'snapshots') return abilities.manageSnapshots
    if (view === 'activity') return isAdmin
    return true
  })

/** One read of the machine per request, shared by its layout and the section below it. */
const readMachinePage = cache(async (hostId: string, uuid: string) =>
  readOrchestratorPage(() => readMachine(hostId, uuid), { allowMissing: true }).catch(error => {
    unstable_rethrow(error)
    // A host or UUID that is not valid has no machine to show.
    if (error instanceof PublicActionError && (error.status === 400 || error.status === 404)) return null
    throw error
  })
)

type MachineRouteParams = Promise<{ hostId: string; uuid: string }>

const FrameContent = async ({ params, children }: { params: MachineRouteParams; children: ReactNode }) => {
  await requireFeature('feature.virtual-machines')
  const [{ hostId, uuid }, user] = await Promise.all([params, getCurrentUser()])
  const abilities = virtualMachineAbilities(user.effectivePermissions, user.isPlatformAdmin)
  if (!abilities.view) notFound()
  const [read, accounts] = await Promise.all([
    readMachinePage(hostId, uuid),
    user.isPlatformAdmin ? listVirtualMachineAccounts() : undefined
  ])
  if (read === null || (!read.ok && read.failure.kind === 'missing')) notFound()
  if (!read.ok) return <MachinePageFailure requestId={read.failure.requestId} />
  return (
    <MachineFrame
      detail={read.data}
      abilities={abilities}
      views={machineViewsFor(abilities, user.isPlatformAdmin)}
      isAdmin={user.isPlatformAdmin}
      viewerUserId={user.id}
      accounts={accounts}
      hostHref={user.isPlatformAdmin ? `/virtual-machines/hosts/${encodeURIComponent(hostId)}` : undefined}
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
  return read?.ok ? read.data.machine : null
}

/** Streams in after the overview, which does not wait for the domain XML. */
const TechnicalDetails = async ({ hostId, uuid }: { hostId: string; uuid: string }) => (
  <MachineTechnicalDetails xml={await loadMachineXml(hostId, uuid)} />
)

/** One section of `/machines/vm/<hostId>/<uuid>[/<subpage>]`, below the frame its layout keeps. */
export const VirtualMachinePageEntry = async ({
  hostId,
  uuid,
  routeView,
  search,
  renderActivity
}: {
  hostId: string
  uuid: string
  routeView: VirtualMachineView
  search: AuditSearchParams
  renderActivity: (activity: ActivityProps) => ReactNode
}) => {
  const user = await getCurrentUser()
  const abilities = virtualMachineAbilities(user.effectivePermissions, user.isPlatformAdmin)
  if (!abilities.view) notFound()
  const allowed = machineViewsFor(abilities, user.isPlatformAdmin)
  // A subpage the account cannot use has no page; the overview and activity share the page's route.
  if (!allowed.includes(routeView)) notFound()
  const asked = Array.isArray(search.view) ? search.view[0] : search.view
  let view = routeView
  let requested: string | undefined
  if (routeView === 'overview') {
    const legacy = legacyVirtualMachineView(asked)
    const queryView = virtualMachineQueryView(legacy)
    // Links from before the subpages named a section in the query.
    if (legacy && legacy !== 'overview' && !queryView && allowed.includes(legacy)) {
      redirect(virtualMachineViewHref(hostId, uuid, legacy))
    }
    view = queryView && allowed.includes(queryView) ? queryView : 'overview'
    requested = asked
  }

  const administersHardware = user.isPlatformAdmin && (view === 'devices' || view === 'xml')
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
    activity = renderActivity({
      ...loaded,
      application: {
        id: `${hostId}/${uuid}`,
        name: machine ? virtualMachineName(machine) : uuid,
        href: virtualMachineViewHref(hostId, uuid),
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
      viewUnavailable={requested !== undefined && requested !== view}
    />
  )
}
