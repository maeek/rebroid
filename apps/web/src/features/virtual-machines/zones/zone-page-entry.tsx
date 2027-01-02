import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { readZoneDirectory } from '@/server/orchestrator/zones/reads'
import { pagePath } from '@/shared/navigation/path'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { ZonePageClient } from './zone-page-client'

export const ZonePageEntry = async ({ zoneId }: { zoneId: string }) => {
  const read = await readOrchestratorPage(readZoneDirectory)
  const t = await getTranslations('zones')
  if (!read.ok)
    return (
      <PlatformRouteUnavailable
        page='/admin/hosts/zones/[zoneId]'
        description={t('description')}
        failure={read.failure}
        backAction={{ label: t('back'), href: pagePath('/admin/hosts/zones') }}
      />
    )
  if (!read.data.zones.some(({ id }) => id === zoneId)) notFound()
  return (
    <ZonePageClient
      zoneId={zoneId}
      directory={read.data}
    />
  )
}
