import { RuntimeContainerDetailPageEntry } from '@/features/platform/pages/runtime-container-detail/page-entry'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/docker/containers/[hostId]/[id]/logs')

export default function RuntimeContainerDetailLogsPage({
  params
}: {
  params: Promise<{ hostId: string; id: string }>
}) {
  return (
    <RuntimeContainerDetailPageEntry
      params={params}
      view='logs'
    />
  )
}
