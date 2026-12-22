import { VolumesPageEntry } from '@/features/virtual-machines/admin/volumes-page-entry'
import { requireFeature } from '@/server/orchestrator/features'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/virtual-machines/storage-pools/[hostId]/[poolUuid]/volumes')

export default async function StoragePoolVolumesTabPage({
  params
}: {
  params: Promise<{ hostId: string; poolUuid: string }>
}) {
  await requireFeature('feature.virtual-machines')
  const { hostId, poolUuid } = await params
  return (
    <VolumesPageEntry
      hostId={hostId}
      poolUuid={poolUuid}
      view='volumes'
    />
  )
}
