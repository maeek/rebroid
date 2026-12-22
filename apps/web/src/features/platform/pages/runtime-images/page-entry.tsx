import { Suspense } from 'react'
import { getTranslations } from 'next-intl/server'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { RuntimeImagesPageClient, RuntimeImagesPageLoading } from '../../components/runtime-images-page-client'
import { loadRuntimeImagesPageData } from './page-data.server'
import type { PlatformGridSearchParams } from '@/shared/model/platform/platform-grid-search'

const RuntimeImagesPageContent = async ({ searchParams }: { searchParams?: Promise<PlatformGridSearchParams> }) => {
  const query = (await searchParams) ?? {}
  const result = await readOrchestratorPage(() => loadRuntimeImagesPageData(query))

  if (!result.ok) {
    const t = await getTranslations('platformPages.runtimeInventory.images')
    return (
      <PlatformRouteUnavailable
        page='/admin/docker/images'
        description={t('description')}
        requestId={result.failure.requestId}
        engineUnavailable={result.failure.engineUnavailable}
      />
    )
  }

  return (
    <RuntimeImagesPageClient
      imagesGrid={result.data.imagesGrid}
      gridQuery={result.data.gridQuery}
    />
  )
}

export function RuntimeImagesPageEntry({ searchParams }: { searchParams?: Promise<PlatformGridSearchParams> }) {
  return (
    <Suspense fallback={<RuntimeImagesPageLoading />}>
      <RuntimeImagesPageContent searchParams={searchParams} />
    </Suspense>
  )
}
