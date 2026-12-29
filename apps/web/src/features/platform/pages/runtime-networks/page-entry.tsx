import { listPlatformNetworksGridAction } from '@/server/orchestrator/platform/network-actions'
import { RuntimeNetworksPageClient } from '../../components/runtime-networks-page-client'
import { runtimeInventoryPageEntry } from '../runtime-inventory-page-entry'

export const RuntimeNetworksPageEntry = runtimeInventoryPageEntry({
  read: listPlatformNetworksGridAction,
  Page: RuntimeNetworksPageClient
})
