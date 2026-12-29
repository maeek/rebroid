import type { ComponentType } from 'react'
import { requireAdmin } from '@/server/auth/authorization'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { streamed } from '@/server/streamed'
import {
  platformGridQueryFromSearchParams,
  type PlatformGridSearchParams
} from '@/shared/model/platform/platform-grid-search'
import type { InventoryGridQuery, InventorySource } from '../hooks/use-inventory-page'

type InventoryPageProps = { searchParams?: Promise<PlatformGridSearchParams> }

/** The page of one kind of Docker resource. It is there at once, and a slow host only holds back the rows. */
export const runtimeInventoryPageEntry = <TGrid,>({
  read,
  Page
}: {
  read: (query: InventoryGridQuery) => Promise<TGrid>
  Page: ComponentType<{ source?: InventorySource<TGrid> }>
}) => {
  const Entry = async ({ searchParams }: InventoryPageProps) => {
    const gridQuery = platformGridQueryFromSearchParams((await searchParams) ?? {})
    await requireAdmin()
    return (
      <Page source={await streamed(readOrchestratorPage(async () => ({ gridQuery, grid: await read(gridQuery) })))} />
    )
  }

  return Entry
}
