import { cache, Suspense, type ReactNode } from 'react'
import { notFound } from 'next/navigation'
import { loadApplicationActivity } from '@/server/audit/application-activity-query'
import { getCurrentUser } from '@/server/auth/authorization'
import { mayRunWorkflows } from '@/server/automations/may-run-workflows'
import { requireFeature } from '@/server/orchestrator/features'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { loadConnectionAccess } from '@/server/orchestrator/virtual-machines/connection-access'
import { readMachine } from '@/server/orchestrator/virtual-machines/reads'
import { streamed } from '@/server/streamed'
import { listVirtualMachineAccounts } from '@/server/users/virtual-machine-owners'
import { virtualMachineName } from '@/shared/model/machines/machine-list-item'
import { virtualMachineViewHref, type VirtualMachineView } from '@/shared/model/machines/virtual-machine-links'
import { pagePath } from '@/shared/navigation/path'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import { canInspectWorkflowRuns, canViewFullWorkflowTrace } from '@/shared/permissions/workflows'
import { PageTop } from '@/shared/ui/page/page-top'
import { loadMachineHardwareLinks } from '../hardware-links.server'
import { loadMachineXml } from '../machine-xml.server'
import {
  MachineDefinitionReads,
  MachineFrame,
  MachinePageFailure,
  MachineRouteSection,
  MachineTechnicalDetails
} from './machine-page-client'
import { MachinePageLoading } from './machine-page-loading'
import { machineViewsFor } from './machine-views'
import type { AuditSearchParams } from '@/shared/contracts/audit'
import type { Route } from 'next'

type ActivityProps = Awaited<ReturnType<typeof loadApplicationActivity>> & {
  application: { id: string; name: string; href: Route; resourceType: string }
}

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
  const [read, accounts, workflows, connections] = await Promise.all([
    readMachinePage(hostId, uuid),
    user.isPlatformAdmin ? listVirtualMachineAccounts() : undefined,
    mayRunWorkflows(user.effectivePermissions),
    loadConnectionAccess(user)
  ])
  if (!read.ok && read.failure.kind === 'missing') notFound()
  if (!read.ok)
    return (
      <MachinePageFailure
        hostId={hostId}
        requestId={read.failure.requestId}
      />
    )
  const views = machineViewsFor(abilities, user.isPlatformAdmin, workflows)
  return (
    <MachineFrame
      detail={read.data}
      abilities={abilities}
      connections={connections}
      views={views}
      isAdmin={user.isPlatformAdmin}
      viewerUserId={user.id}
      accounts={accounts}
      hostHref={user.isPlatformAdmin ? pagePath('/admin/hosts/[hostId]', { hostId }) : undefined}
    >
      <MachineRouteSection
        views={views}
        workflows={{
          canViewFullTrace: canViewFullWorkflowTrace(user.effectivePermissions),
          canTrySteps: canInspectWorkflowRuns(user.effectivePermissions)
        }}
      >
        {children}
      </MachineRouteSection>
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

/** The machine for a section that names it, or null when the frame already reports the failure. */
const machineOf = async (hostId: string, uuid: string) => {
  const read = await readMachinePage(hostId, uuid)
  return read.ok ? read.data.machine : null
}

const readHardwareLinks = async (hostId: string, uuid: string) => {
  const machine = await machineOf(hostId, uuid)
  return machine ? loadMachineHardwareLinks(machine) : undefined
}

/** Streams in after the overview, which does not wait for the domain XML. */
const TechnicalDetails = async ({ hostId, uuid }: { hostId: string; uuid: string }) => (
  <MachineTechnicalDetails xml={await loadMachineXml(hostId, uuid)} />
)

/**
 * The page of one section, below the frame its layout keeps. The frame draws the section itself. The page checks that
 * the account may still open it, and brings what only the server can add.
 */
export const machineSectionPage =
  (view: VirtualMachineView, renderActivity?: (activity: ActivityProps) => ReactNode) =>
  async ({ params, searchParams }: { params: MachineRouteParams; searchParams: Promise<AuditSearchParams> }) => {
    await requireFeature('feature.virtual-machines')
    const [{ hostId, uuid }, search, user] = await Promise.all([params, searchParams, getCurrentUser()])
    const abilities = virtualMachineAbilities(user.effectivePermissions, user.isPlatformAdmin)
    // A section the account cannot use has no page.
    const workflows = view === 'workflows' && (await mayRunWorkflows(user.effectivePermissions))
    if (!abilities.view || !machineViewsFor(abilities, user.isPlatformAdmin, workflows).includes(view)) notFound()

    if (view === 'overview' && user.isPlatformAdmin)
      return (
        <>
          <PageTop />
          <Suspense fallback={<MachineTechnicalDetails />}>
            <TechnicalDetails
              hostId={hostId}
              uuid={uuid}
            />
          </Suspense>
        </>
      )
    if (view === 'hardware' || view === 'xml' || view === 'recovery') {
      const administersHardware = user.isPlatformAdmin && view !== 'recovery'
      // The hardware editor reads platform facts from the XML; XML and Recovery show it.
      const [xml, links] = await Promise.all([
        view !== 'hardware' || administersHardware ? streamed(loadMachineXml(hostId, uuid)) : undefined,
        administersHardware ? streamed(readHardwareLinks(hostId, uuid)) : undefined
      ])
      return (
        <>
          <PageTop />
          {xml ? (
            <MachineDefinitionReads
              xml={xml}
              links={links}
            />
          ) : null}
        </>
      )
    }
    if (view !== 'activity') return <PageTop />
    const [machine, loaded] = await Promise.all([
      machineOf(hostId, uuid),
      loadApplicationActivity(`${hostId}/${uuid}`, search, 'virtual_machine')
    ])
    return (
      <>
        <PageTop />
        {renderActivity?.({
          ...loaded,
          application: {
            id: `${hostId}/${uuid}`,
            name: machine ? virtualMachineName(machine) : uuid,
            href: virtualMachineViewHref(hostId, uuid, 'activity'),
            resourceType: 'virtual_machine'
          }
        })}
      </>
    )
  }
