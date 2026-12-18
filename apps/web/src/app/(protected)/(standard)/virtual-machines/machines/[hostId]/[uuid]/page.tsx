import { ActivityEventsTable } from '@/features/settings/activity/activity-events-table'
import { RawMachinePageEntry } from '@/features/virtual-machines/admin/raw-machine-page-entry'
import { requireFeature } from '@/server/orchestrator/features'
import type { AuditSearchParams } from '@/shared/contracts/audit'

export default async function RawMachinePage({
  params,
  searchParams
}: {
  params: Promise<{ hostId: string; uuid: string }>
  searchParams: Promise<AuditSearchParams>
}) {
  await requireFeature('feature.virtual-machines')
  const [{ hostId, uuid }, search] = await Promise.all([params, searchParams])
  return (
    <RawMachinePageEntry
      hostId={hostId}
      uuid={uuid}
      routeView='overview'
      search={search}
      renderActivity={activity => <ActivityEventsTable {...activity} />}
    />
  )
}
