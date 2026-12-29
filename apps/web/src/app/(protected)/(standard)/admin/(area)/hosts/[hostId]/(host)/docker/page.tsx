import { requireFeature } from '@/server/orchestrator/features'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/hosts/[hostId]/docker')

/** The layout shows this section. */
export default async function HostDockerPage() {
  await requireFeature('feature.docker')
  return null
}
