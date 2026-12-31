import { readPlatformNetworks } from '@/server/orchestrator/platform/inventory-reads'
import { RuntimeNetworksPageClient } from '../../components/runtime-networks-page-client'
import { runtimeInventoryPageEntry } from '../runtime-inventory-page-entry'

export const RuntimeNetworksPageEntry = runtimeInventoryPageEntry({
  read: readPlatformNetworks,
  Page: RuntimeNetworksPageClient
})
