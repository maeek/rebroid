import { Suspense } from 'react'
import { getTranslations } from 'next-intl/server'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import {
  RuntimeContainersPageClient,
  RuntimeContainersPageLoading
} from '../../components/runtime-containers-page-client'
import { loadRuntimeContainersPageData } from './page-data.server'
import type { PlatformGridSearchParams } from '@/shared/model/platform/platform-grid-search'

const RuntimeContainersPageContent = async ({ searchParams }: { searchParams?: Promise<PlatformGridSearchParams> }) => {
  const query = (await searchParams) ?? {}
  const result = await readOrchestratorPage(() => loadRuntimeContainersPageData(query))

  if (!result.ok) {
    const [t, pages] = await Promise.all([
      getTranslations('platformPages.runtimeInventory.containers'),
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
    <RuntimeContainersPageClient
      containersGrid={result.data.containersGrid}
      gridQuery={result.data.gridQuery}
    />
  )
}

export function RuntimeContainersPageEntry({ searchParams }: { searchParams?: Promise<PlatformGridSearchParams> }) {
  return (
    <Suspense fallback={<RuntimeContainersPageLoading />}>
      <RuntimeContainersPageContent searchParams={searchParams} />
    </Suspense>
  )
}
