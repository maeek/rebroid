import { StoragePoolsPageEntry } from '@/features/virtual-machines/admin/storage-pools-page-entry'
import { requireFeature } from '@/server/orchestrator/features'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/virtual-machines/storage-pools')

export default async function StoragePoolsPage() {
  await requireFeature('feature.virtual-machines')
  return <StoragePoolsPageEntry />
}
