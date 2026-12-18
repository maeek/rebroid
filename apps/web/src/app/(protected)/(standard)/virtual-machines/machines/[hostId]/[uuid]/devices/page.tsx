import { RawMachinePageEntry } from '@/features/virtual-machines/admin/raw-machine-page-entry'
import { requireFeature } from '@/server/orchestrator/features'

export default async function RawMachineDevicesPage({ params }: { params: Promise<{ hostId: string; uuid: string }> }) {
  await requireFeature('feature.virtual-machines')
  const { hostId, uuid } = await params
  return (
    <RawMachinePageEntry
      hostId={hostId}
      uuid={uuid}
      routeView='devices'
      search={{}}
      renderActivity={() => null}
    />
  )
}
