import { Suspense, type ComponentType } from 'react'
import { getTranslations } from 'next-intl/server'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import {
  platformGridQueryFromSearchParams,
  type PlatformGridSearchParams
} from '@/shared/model/platform/platform-grid-search'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import type { RuntimeInventoryResource } from './runtime-inventory-page-headers'

type InventoryPageProps = { searchParams?: Promise<PlatformGridSearchParams> }
type InventoryGridQuery = ReturnType<typeof platformGridQueryFromSearchParams>

/** The page of one kind of Docker resource: its skeleton, its list, and what it shows while Docker does not answer. */
export const runtimeInventoryPageEntry = <TGrid,>({
  resource,
  read,
  Page,
  Loading
}: {
  resource: RuntimeInventoryResource
  read: (query: InventoryGridQuery) => Promise<TGrid>
  Page: ComponentType<{ grid: TGrid; gridQuery: InventoryGridQuery }>
  Loading: ComponentType
}) => {
  const Content = async ({ searchParams }: InventoryPageProps) => {
    const gridQuery = platformGridQueryFromSearchParams((await searchParams) ?? {})
    const result = await readOrchestratorPage(() => read(gridQuery))
    if (!result.ok) {
      const t = await getTranslations('platformPages.runtimeInventory')
      return (
        <PlatformRouteUnavailable
          page={`/admin/docker/${resource}`}
          description={t(`${resource}.description`)}
          requestId={result.failure.requestId}
          engineUnavailable={result.failure.engineUnavailable}
        />
      )
    }
    return (
      <Page
        grid={result.data}
        gridQuery={gridQuery}
      />
    )
  }

  const Entry = ({ searchParams }: InventoryPageProps) => (
    <Suspense fallback={<Loading />}>
      <Content searchParams={searchParams} />
    </Suspense>
  )
  return Entry
}
