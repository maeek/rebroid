import { RuntimeNetworkDetailPageEntry } from '@/features/platform/pages/runtime-network-detail/page-entry'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/docker/networks/[id]')

export default function RuntimeNetworkDetailPage({ params }: { params: Promise<{ id: string }> }) {
  return <RuntimeNetworkDetailPageEntry params={params} />
}
