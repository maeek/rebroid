import { listPlatformNetworksGridAction } from '@/server/orchestrator/platform/network-actions'
import { RuntimeNetworksPageClient, RuntimeNetworksPageLoading } from '../../components/runtime-networks-page-client'
import { runtimeInventoryPageEntry } from '../runtime-inventory-page-entry'

export const RuntimeNetworksPageEntry = runtimeInventoryPageEntry({
  resource: 'networks',
  read: listPlatformNetworksGridAction,
  Page: RuntimeNetworksPageClient,
  Loading: RuntimeNetworksPageLoading
})
