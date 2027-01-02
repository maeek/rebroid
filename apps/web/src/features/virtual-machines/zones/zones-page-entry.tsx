import { getTranslations } from 'next-intl/server'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { readZoneDirectory } from '@/server/orchestrator/zones/reads'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { ZonesPageClient } from './zones-page-client'

export const ZonesPageEntry = async () => {
  const read = await readOrchestratorPage(readZoneDirectory)
  if (read.ok) return <ZonesPageClient directory={read.data} />
  const t = await getTranslations('zones')
  return (
    <PlatformRouteUnavailable
      page='/admin/hosts/zones'
      description={t('description')}
      failure={read.failure}
      backAction={null}
    />
  )
}
