import { readPlatformContainers } from '@/server/orchestrator/platform/inventory-reads'
import { RuntimeContainersPageClient } from '../../components/runtime-containers-page-client'
import { runtimeInventoryPageEntry } from '../runtime-inventory-page-entry'

export const RuntimeContainersPageEntry = runtimeInventoryPageEntry({
  read: readPlatformContainers,
  Page: RuntimeContainersPageClient
})
