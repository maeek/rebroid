import { StoragePoolsPageEntry } from '@/features/virtual-machines/admin/storage-pools-page-entry'
import { requireFeature } from '@/server/orchestrator/features'

export default async function StoragePoolsPage({
  searchParams
}: {
  searchParams: Promise<{ host?: string | string[] }>
}) {
  await requireFeature('feature.virtual-machines')
  const { host } = await searchParams
  return <StoragePoolsPageEntry host={typeof host === 'string' ? host : undefined} />
}
