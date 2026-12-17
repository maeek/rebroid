import { VolumesPageEntry } from '@/features/virtual-machines/admin/volumes-page-entry'
import { requireFeature } from '@/server/orchestrator/features'

export default async function StoragePoolVolumesPage({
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
    />
  )
}
