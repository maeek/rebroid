import { ZonesPageEntry } from '@/features/virtual-machines/zones/zones-page-entry'
import { requireFeature } from '@/server/orchestrator/features'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/hosts/zones')

export default async function ZonesPage() {
  await requireFeature('feature.agents')
  return <ZonesPageEntry />
}
