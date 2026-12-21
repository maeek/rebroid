import { NetworkPageEntry } from '@/features/virtual-machines/admin/network-page-entry'
import { requireFeature } from '@/server/orchestrator/features'

export default async function NetworkMachinesPage({
  params
}: {
  params: Promise<{ hostId: string; networkUuid: string }>
}) {
  await requireFeature('feature.virtual-machines')
  const { hostId, networkUuid } = await params
  return (
    <NetworkPageEntry
      hostId={hostId}
      uuid={networkUuid}
      view='machines'
    />
  )
}
