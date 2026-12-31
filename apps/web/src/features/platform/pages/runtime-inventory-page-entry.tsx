import type { ComponentType } from 'react'
import { requireAdmin } from '@/server/auth/authorization'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { streamed } from '@/server/streamed'
import type { InventorySource } from '../hooks/use-inventory-page'
import type { DockerInventory } from '@/shared/contracts/platform'

/** The page of one kind of Docker resource. It is there at once, and a slow host only holds back the rows. */
export const runtimeInventoryPageEntry = <Row,>({
  read,
  Page
}: {
  read: () => Promise<DockerInventory<Row>>
  Page: ComponentType<{ source?: InventorySource<Row> }>
}) => {
  const Entry = async () => {
    await requireAdmin()
    return <Page source={await streamed(readOrchestratorPage(read))} />
  }

  return Entry
}
