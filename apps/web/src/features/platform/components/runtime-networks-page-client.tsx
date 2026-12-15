'use client'

import { useMemo } from 'react'
import { useInventoryRefresh } from '@/hooks/use-router-refresh'
import { RuntimeInventoryLoadingSection } from './runtime-inventory-loading-section'
import { RuntimeInventoryPage } from './runtime-inventory-page'
import { RuntimeNetworksSection } from './runtime-networks-section'
import { createNetworkColumns } from './runtime-networks-table-parts'
import type { PlatformNetworksGridResult, PlatformNetworksGridQuery } from '@/shared/contracts/platform'

export const RuntimeNetworksPageClient = ({
  networksGrid,
  gridQuery
}: {
  networksGrid: PlatformNetworksGridResult
  gridQuery: PlatformNetworksGridQuery
}) => {
  const refresh = useInventoryRefresh(networksGrid)

  return (
    <RuntimeInventoryPage
      resource='networks'
      refresh={refresh}
    >
      <RuntimeNetworksSection
        networksGrid={networksGrid}
        gridQuery={gridQuery}
      />
    </RuntimeInventoryPage>
  )
}

export const RuntimeNetworksPageLoading = () => {
  const columns = useMemo(() => createNetworkColumns(), [])
  return (
    <RuntimeInventoryPage resource='networks'>
      <RuntimeInventoryLoadingSection
        actionLabels={['Remove selected']}
        columns={columns}
        searchScope='networks'
        searchPlaceholder='Search networks'
      />
    </RuntimeInventoryPage>
  )
}
