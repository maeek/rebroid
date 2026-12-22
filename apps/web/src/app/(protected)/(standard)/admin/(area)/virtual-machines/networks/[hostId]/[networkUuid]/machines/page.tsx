import { NetworkPageEntry } from '@/features/virtual-machines/admin/network-page-entry'
import { requireFeature } from '@/server/orchestrator/features'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/virtual-machines/networks/[hostId]/[networkUuid]/machines')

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
