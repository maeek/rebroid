import { ZonePageEntry } from '@/features/virtual-machines/zones/zone-page-entry'
import { requireFeature } from '@/server/orchestrator/features'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/hosts/zones/[zoneId]')

export default async function ZonePage({ params }: { params: Promise<{ zoneId: string }> }) {
  await requireFeature('feature.agents')
  return <ZonePageEntry zoneId={(await params).zoneId} />
}
