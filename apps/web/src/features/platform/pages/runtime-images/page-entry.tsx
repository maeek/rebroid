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
    const [t, pages] = await Promise.all([
      getTranslations('platformPages.runtimeInventory.images'),
      getTranslations('shell.navigation.pages')
    ])
    return (
      <PlatformRouteUnavailable
        title={t('title')}
        description={t('description')}
        requestId={result.failure.requestId}
        section={{ label: pages('docker') }}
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
