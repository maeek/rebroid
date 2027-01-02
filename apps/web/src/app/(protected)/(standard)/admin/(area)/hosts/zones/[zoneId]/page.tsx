import { ZonePageEntry } from '@/features/virtual-machines/zones/zone-page-entry'
import { requireHostPages } from '@/server/orchestrator/features'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/hosts/zones/[zoneId]')

export default async function ZonePage({ params }: { params: Promise<{ zoneId: string }> }) {
  await requireHostPages()
  return <ZonePageEntry zoneId={(await params).zoneId} />
}
