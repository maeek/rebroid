import { StoragePoolsPageEntry } from '@/features/virtual-machines/admin/storage-pools-page-entry'
import { requireFeature } from '@/server/orchestrator/features'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/virtual-machines/storage-pools')

export default async function StoragePoolsPage({
  searchParams
}: {
  searchParams: Promise<{ host?: string | string[] }>
}) {
  await requireFeature('feature.virtual-machines')
  const { host } = await searchParams
  return <StoragePoolsPageEntry host={typeof host === 'string' ? host : undefined} />
}
