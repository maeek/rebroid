import { Suspense, type ReactNode } from 'react'
import { loadApplicationActivity } from '@/server/audit/application-activity-query'
import { virtualMachineName } from '@/shared/model/machines/machine-list-item'
import { rawVirtualMachineHref, type VirtualMachineView } from '@/shared/model/machines/virtual-machine-links'
import { RawMachinePageClient, rawMachineViews } from './raw-machine-page-client'
import { loadRawMachinePageData } from './raw-machine-page-data.server'
import { RawMachinePageLoading } from './raw-machine-page-loading'
import type { AuditSearchParams } from '@/shared/contracts/audit'

type ActivityProps = Awaited<ReturnType<typeof loadApplicationActivity>> & {
  application: { id: string; name: string; href: string; resourceType: string }
}

const RawMachinePageContent = async ({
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
  // Activity shares the overview's route, as on the machine page.
  const asked = Array.isArray(search.view) ? search.view[0] : search.view
  const view = routeView === 'overview' && (asked === 'activity' || asked === 'recovery') ? asked : routeView
  const data = await loadRawMachinePageData(hostId, uuid, view)
  let activity: ReactNode
  if (view === 'activity' && data.detail) {
    const loaded = await loadApplicationActivity(`${hostId}/${uuid}`, search, 'virtual_machine')
    activity = renderActivity({
      ...loaded,
      application: {
        id: `${hostId}/${uuid}`,
        name: virtualMachineName(data.detail.machine),
        href: rawVirtualMachineHref(hostId, uuid),
        resourceType: 'virtual_machine'
      }
    })
  }
  return (
    <RawMachinePageClient
      {...data}
      view={view}
      views={rawMachineViews}
      activity={activity}
    />
  )
}

/** `/virtual-machines/machines/<hostId>/<uuid>[/<subpage>]`: one machine, with the same sections as its machine page. */
export const RawMachinePageEntry = (props: {
  hostId: string
  uuid: string
  routeView: VirtualMachineView
  search: AuditSearchParams
  renderActivity: (activity: ActivityProps) => ReactNode
}) => (
  <Suspense fallback={<RawMachinePageLoading />}>
    <RawMachinePageContent {...props} />
  </Suspense>
)
