import { RuntimeNetworkDetailPageEntry } from '@/features/platform/pages/runtime-network-detail/page-entry'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/docker/networks/[hostId]/[id]/inspect')

export default function RuntimeNetworkDetailInspectPage({
  params
}: {
  params: Promise<{ hostId: string; id: string }>
}) {
  return (
    <RuntimeNetworkDetailPageEntry
      params={params}
      view='inspect'
    />
  )
}
