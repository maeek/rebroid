import { NetworksPageEntry } from '@/features/virtual-machines/admin/networks-page-entry'
import { requireFeature } from '@/server/orchestrator/features'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/virtual-machines/networks')

export default async function NetworksPage() {
  await requireFeature('feature.virtual-machines')
  return <NetworksPageEntry />
}
