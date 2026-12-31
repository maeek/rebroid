'use client'

import { useInventoryPage, type InventorySource } from '../hooks/use-inventory-page'
import { RuntimeInventoryPage } from './runtime-inventory-page'
import { RuntimeNetworksSection } from './runtime-networks-section'
import type { PlatformNetwork } from '@/shared/contracts/platform'

export const RuntimeNetworksPageClient = ({ source }: { source?: InventorySource<PlatformNetwork> }) => {
  const page = useInventoryPage('networks', source)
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
