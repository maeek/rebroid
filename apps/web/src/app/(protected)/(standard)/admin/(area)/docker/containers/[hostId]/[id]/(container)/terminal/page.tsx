import { notFound } from 'next/navigation'
import { canOpenContainerTerminal } from '@/features/platform/pages/runtime-container-detail/page-data.server'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/docker/containers/[hostId]/[id]/terminal')

/** The layout shows this section, and leaves it out for an account that may not open it. */
export default async function RuntimeContainerDetailTerminalPage({ params }: { params: Promise<{ hostId: string }> }) {
  if (!(await canOpenContainerTerminal((await params).hostId))) notFound()
  return null
}
