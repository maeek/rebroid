import { Suspense } from 'react'
import { getTranslations } from 'next-intl/server'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { RuntimeNetworksPageClient, RuntimeNetworksPageLoading } from '../../components/runtime-networks-page-client'
import { loadRuntimeNetworksPageData } from './page-data.server'
import type { PlatformGridSearchParams } from '@/shared/model/platform/platform-grid-search'

const RuntimeNetworksPageContent = async ({ searchParams }: { searchParams?: Promise<PlatformGridSearchParams> }) => {
  const query = (await searchParams) ?? {}
  const result = await readOrchestratorPage(() => loadRuntimeNetworksPageData(query))

  if (!result.ok) {
    const t = await getTranslations('platformPages.runtimeInventory.networks')
    return (
      <PlatformRouteUnavailable
        page='/admin/docker/networks'
        description={t('description')}
        requestId={result.failure.requestId}
        engineUnavailable={result.failure.engineUnavailable}
      />
    )
  }

  return (
    <RuntimeNetworksPageClient
      networksGrid={result.data.networksGrid}
      gridQuery={result.data.gridQuery}
    />
  )
}

export function RuntimeNetworksPageEntry({ searchParams }: { searchParams?: Promise<PlatformGridSearchParams> }) {
  return (
    <Suspense fallback={<RuntimeNetworksPageLoading />}>
      <RuntimeNetworksPageContent searchParams={searchParams} />
    </Suspense>
  )
}
