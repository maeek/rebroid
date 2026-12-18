import { Suspense, type ReactNode } from 'react'
import { notFound, redirect, unstable_rethrow } from 'next/navigation'
import { loadApplicationActivity } from '@/server/audit/application-activity-query'
import { getCurrentUser } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { readMachine } from '@/server/orchestrator/virtual-machines/reads'
import { listVirtualMachineAccounts } from '@/server/users/virtual-machine-owners'
import { virtualMachineName } from '@/shared/model/machines/machine-list-item'
import {
  virtualMachineViewHref,
  virtualMachineViews,
  type VirtualMachineView
} from '@/shared/model/machines/virtual-machine-links'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import { loadMachineHardwareLinks } from '../hardware-links.server'
import { loadMachineXml } from '../machine-xml.server'
import { MachinePageClient, MachinePageFailure } from './machine-page-client'
import { MachinePageLoading } from './machine-page-loading'
import type { AuditSearchParams } from '@/shared/contracts/audit'
import type { VirtualMachineAbilities } from '@/shared/permissions/virtual-machines'

type ActivityProps = Awaited<ReturnType<typeof loadApplicationActivity>> & {
  application: { id: string; name: string; href: string; resourceType: string }
}

/** The sections an account may open. Hardware needs backend details, Settings the autostart permission. */
export const machineViewsFor = (abilities: VirtualMachineAbilities, isAdmin: boolean): VirtualMachineView[] =>
  virtualMachineViews.filter(view => {
    if (view === 'console') return abilities.openConsole || abilities.configureConsole
    if (view === 'hardware' || view === 'xml') return abilities.viewBackendDetails
    if (view === 'activity') return isAdmin
    if (view === 'edit') return abilities.editDetails || abilities.changeAutostart
    return true
  })

const Content = async ({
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

  const read = await readOrchestratorPage(() => readMachine(hostId, uuid), { allowMissing: true }).catch(error => {
    unstable_rethrow(error)
    // A host or UUID that is not valid has no machine to show.
    if (error instanceof PublicActionError && (error.status === 400 || error.status === 404)) return null
    throw error
  })
  if (read === null || (!read.ok && read.failure.kind === 'missing')) notFound()
  if (!read.ok) return <MachinePageFailure requestId={read.failure.requestId} />

  const allowed = machineViewsFor(abilities, user.isPlatformAdmin)
  const asked = Array.isArray(search.view) ? search.view[0] : search.view
  // A subpage the account cannot use has no page; the overview and activity share the page's route.
  if (!allowed.includes(routeView)) notFound()
  const detail = read.data
  const views = allowed
  let view = routeView
  let requested: string | undefined
  if (routeView === 'overview') {
    const legacy = virtualMachineViews.find(candidate => candidate === asked)
    // Links from before the subpages named a section in the query.
    if (legacy && legacy !== 'overview' && legacy !== 'activity' && allowed.includes(legacy)) {
      redirect(virtualMachineViewHref(hostId, uuid, legacy))
    }
    view = legacy === 'activity' && allowed.includes('activity') ? 'activity' : 'overview'
    requested = asked
  }

  const [accounts, xml, links] = await Promise.all([
    user.isPlatformAdmin ? listVirtualMachineAccounts() : undefined,
    view === 'hardware' || view === 'xml' ? loadMachineXml(hostId, uuid) : undefined,
    user.isPlatformAdmin && view === 'hardware' ? loadMachineHardwareLinks(detail.machine) : undefined
  ])
  let activity: ReactNode
  if (view === 'activity') {
    const loaded = await loadApplicationActivity(`${hostId}/${uuid}`, search, 'virtual_machine')
    activity = renderActivity({
      ...loaded,
      application: {
        id: `${hostId}/${uuid}`,
        name: virtualMachineName(detail.machine),
        href: virtualMachineViewHref(hostId, uuid),
        resourceType: 'virtual_machine'
      }
    })
  }

  return (
    <MachinePageClient
      detail={detail}
      abilities={abilities}
      views={views}
      view={view}
      isAdmin={user.isPlatformAdmin}
      accounts={accounts}
      xml={xml}
      links={links}
      activity={activity}
      viewUnavailable={requested !== undefined && requested !== view}
      hostHref={user.isPlatformAdmin ? `/virtual-machines/hosts/${encodeURIComponent(hostId)}` : undefined}
    />
  )
}

/** `/machines/vm/<hostId>/<uuid>[/<subpage>]`: one virtual machine, with its console on top. */
export const VirtualMachinePageEntry = (props: {
  hostId: string
  uuid: string
  routeView: VirtualMachineView
  search: AuditSearchParams
  renderActivity: (activity: ActivityProps) => ReactNode
}) => (
  <Suspense
    key={`${props.hostId}/${props.uuid}`}
    fallback={<MachinePageLoading />}
  >
    <Content {...props} />
  </Suspense>
)
