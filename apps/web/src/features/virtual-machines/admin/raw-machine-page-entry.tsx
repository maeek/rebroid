import { Suspense, type ReactNode } from 'react'
import { loadApplicationActivity } from '@/server/audit/application-activity-query'
import { requireFeature } from '@/server/orchestrator/features'
import { virtualMachineName } from '@/shared/model/machines/machine-list-item'
import {
  rawVirtualMachineHref,
  virtualMachineQueryView,
  type VirtualMachineView
} from '@/shared/model/machines/virtual-machine-links'
import { RawMachineFrame, RawMachinePageClient, RawMachineSections, rawMachineViews } from './raw-machine-page-client'
import { loadRawMachineFrameData, loadRawMachineSectionData } from './raw-machine-page-data.server'
import { RawMachinePageLoading } from './raw-machine-page-loading'
import type { AuditSearchParams } from '@/shared/contracts/audit'

type ActivityProps = Awaited<ReturnType<typeof loadApplicationActivity>> & {
  application: { id: string; name: string; href: string; resourceType: string }
}

type MachineRouteParams = Promise<{ hostId: string; uuid: string }>

const RawMachineFrameContent = async ({ params, children }: { params: MachineRouteParams; children: ReactNode }) => {
  await requireFeature('feature.virtual-machines')
  const { hostId, uuid } = await params
  const data = await loadRawMachineFrameData(hostId, uuid)
  if (!data.detail) return <RawMachinePageClient requestId={data.requestId} />
  return (
    <RawMachineFrame
      detail={data.detail}
      accounts={data.accounts ?? []}
      views={rawMachineViews}
    >
      {children}
    </RawMachineFrame>
  )
}

/**
 * `/virtual-machines/machines/<hostId>/<uuid>`'s layout: the heading, tabs and live stream, read once and kept while
 * the sections below change. It awaits nothing before its fallback, so opening a machine never holds up navigation.
 */
export const RawMachineFrameEntry = ({ params, children }: { params: MachineRouteParams; children: ReactNode }) => (
  <Suspense fallback={<RawMachinePageLoading />}>
    <RawMachineFrameContent params={params}>{children}</RawMachineFrameContent>
  </Suspense>
)

/** One section of `/virtual-machines/machines/<hostId>/<uuid>[/<subpage>]`, below the frame its layout keeps. */
export const RawMachinePageEntry = async ({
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
  // Activity, recovery and health share the overview's route, as on the machine page.
  const asked = Array.isArray(search.view) ? search.view[0] : search.view
  const view = (routeView === 'overview' && virtualMachineQueryView(asked)) || routeView
  const [data, loaded] = await Promise.all([
    loadRawMachineSectionData(hostId, uuid, view),
    view === 'activity' ? loadApplicationActivity(`${hostId}/${uuid}`, search, 'virtual_machine') : undefined
  ])
  let activity: ReactNode
  if (loaded) {
    activity = renderActivity({
      ...loaded,
      application: {
        id: `${hostId}/${uuid}`,
        name: data.machine ? virtualMachineName(data.machine) : uuid,
        href: rawVirtualMachineHref(hostId, uuid),
        resourceType: 'virtual_machine'
      }
    })
  }
  return (
    <RawMachineSections
      view={view}
      xml={data.xml}
      links={data.links}
      activity={activity}
    />
  )
}
