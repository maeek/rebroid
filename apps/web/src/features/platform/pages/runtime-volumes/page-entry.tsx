import { Suspense } from 'react'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { RuntimeVolumesPageClient, RuntimeVolumesPageLoading } from '../../components/runtime-volumes-page-client'
import { runtimeInventoryPageHeaders } from '../runtime-inventory-page-headers'
import { loadRuntimeVolumesPageData } from './page-data.server'
import type { PlatformGridSearchParams } from '@/shared/model/platform/platform-grid-search'

const RuntimeVolumesPageContent = async ({ searchParams }: { searchParams?: Promise<PlatformGridSearchParams> }) => {
  const query = (await searchParams) ?? {}
  const result = await readOrchestratorPage(() => loadRuntimeVolumesPageData(query))

  if (!result.ok) {
    return (
      <PlatformRouteUnavailable
        {...runtimeInventoryPageHeaders.volumes}
        requestId={result.failure.requestId}
        section={{ label: 'Docker' }}
      />
    )
  }

  return (
    <RuntimeVolumesPageClient
      volumesGrid={result.data.volumesGrid}
      gridQuery={result.data.gridQuery}
    />
  )
}

export function RuntimeVolumesPageEntry({ searchParams }: { searchParams?: Promise<PlatformGridSearchParams> }) {
  return (
    <Suspense fallback={<RuntimeVolumesPageLoading />}>
      <RuntimeVolumesPageContent searchParams={searchParams} />
    </Suspense>
  )
}
