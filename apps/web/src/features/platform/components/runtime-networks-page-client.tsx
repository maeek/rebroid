'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { useInventoryRefresh } from '@/hooks/use-router-refresh'
import { RuntimeInventoryLoadingSection } from './runtime-inventory-loading-section'
import { RuntimeInventoryPage } from './runtime-inventory-page'
import { RuntimeNetworksSection } from './runtime-networks-section'
import { createNetworkColumns } from './runtime-networks-table-parts'
import type { PlatformNetworksGridResult, PlatformNetworksGridQuery } from '@/shared/contracts/platform'

export const RuntimeNetworksPageClient = ({
  grid,
  gridQuery
}: {
  grid: PlatformNetworksGridResult
  gridQuery: PlatformNetworksGridQuery
}) => {
  const refresh = useInventoryRefresh(grid)

  return (
    <RuntimeInventoryPage
      resource='networks'
      refresh={refresh}
    >
      <RuntimeNetworksSection
        grid={grid}
        gridQuery={gridQuery}
      />
    </RuntimeInventoryPage>
  )
}

export const RuntimeNetworksPageLoading = () => {
  const t = useTranslations('platform')
  const columns = useMemo(() => createNetworkColumns(t), [t])
  return (
    <RuntimeInventoryPage resource='networks'>
      <RuntimeInventoryLoadingSection
        resource='networks'
        columns={columns}
      />
    </RuntimeInventoryPage>
  )
}
