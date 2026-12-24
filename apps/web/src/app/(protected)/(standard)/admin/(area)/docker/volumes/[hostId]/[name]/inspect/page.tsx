import { RuntimeVolumeDetailPageEntry } from '@/features/platform/pages/runtime-volume-detail/page-entry'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/docker/volumes/[hostId]/[name]/inspect')

export default function RuntimeVolumeDetailInspectPage({
  params
}: {
  params: Promise<{ hostId: string; name: string }>
}) {
  return (
    <RuntimeVolumeDetailPageEntry
      params={params}
      view='inspect'
    />
  )
}
