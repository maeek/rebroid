import { VirtualMachinePageEntry } from '@/features/virtual-machines/machine/machine-page-entry'
import { requireFeature } from '@/server/orchestrator/features'

export default async function VirtualMachineHardwarePage({
  params
}: {
  params: Promise<{ hostId: string; uuid: string }>
}) {
  await requireFeature('feature.virtual-machines')
  const { hostId, uuid } = await params
  return (
    <VirtualMachinePageEntry
      hostId={hostId}
      uuid={uuid}
      routeView='hardware'
      search={{}}
      renderActivity={() => null}
    />
  )
}
