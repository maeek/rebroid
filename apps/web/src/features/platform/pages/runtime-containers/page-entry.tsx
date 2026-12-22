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
    const t = await getTranslations('platformPages.runtimeInventory.containers')
    return (
      <PlatformRouteUnavailable
        page='/admin/docker/containers'
        description={t('description')}
        requestId={result.failure.requestId}
        engineUnavailable={result.failure.engineUnavailable}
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
