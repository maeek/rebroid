import { ContainerEditPageEntry } from '@/features/platform/pages/container-edit/page-entry'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/docker/containers/[hostId]/[id]/edit')

export default async function EditContainerPage({ params }: { params: Promise<{ hostId: string; id: string }> }) {
  const { hostId, id } = await params
  return (
    <ContainerEditPageEntry
      hostId={hostId}
      id={id}
    />
  )
}
