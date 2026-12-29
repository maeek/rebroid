'use client'

import { useInventoryPage, type InventorySource } from '../hooks/use-inventory-page'
import { RuntimeInventoryPage } from './runtime-inventory-page'
import { RuntimeNetworksSection } from './runtime-networks-section'
import type { PlatformNetworksGridResult } from '@/shared/contracts/platform'

const noNetworks: PlatformNetworksGridResult = {
  items: [],
  hosts: [],
  unavailableHosts: [],
  facets: { drivers: [], scopes: [] }
}

export const RuntimeNetworksPageClient = ({ source }: { source?: InventorySource<PlatformNetworksGridResult> }) => {
  const page = useInventoryPage('networks', source, noNetworks)
  return (
    <RuntimeInventoryPage
      resource='networks'
      page={page}
    >
      <RuntimeNetworksSection {...page.list} />
    </RuntimeInventoryPage>
  )
}

export const RuntimeNetworksPageLoading = () => <RuntimeNetworksPageClient />
