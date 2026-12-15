'use client'

import { useMemo } from 'react'
import { useInventoryRefresh } from '@/hooks/use-router-refresh'
import { RuntimeInventoryLoadingSection } from './runtime-inventory-loading-section'
import { RuntimeInventoryPage } from './runtime-inventory-page'
import { RuntimeVolumesSection } from './runtime-volumes-section'
import { createVolumeColumns } from './runtime-volumes-table-parts'
import type { PlatformVolumesGridResult, PlatformVolumesGridQuery } from '@/shared/contracts/platform'

export const RuntimeVolumesPageClient = ({
  volumesGrid,
  gridQuery
}: {
  volumesGrid: PlatformVolumesGridResult
  gridQuery: PlatformVolumesGridQuery
}) => {
  const refresh = useInventoryRefresh(volumesGrid)

  return (
    <RuntimeInventoryPage
      resource='volumes'
      refresh={refresh}
    >
      <RuntimeVolumesSection
        volumesGrid={volumesGrid}
        gridQuery={gridQuery}
      />
    </RuntimeInventoryPage>
  )
}

export const RuntimeVolumesPageLoading = () => {
  const columns = useMemo(() => createVolumeColumns(), [])
  return (
    <RuntimeInventoryPage resource='volumes'>
      <RuntimeInventoryLoadingSection
        actionLabels={[]}
        columns={columns}
        searchScope='volumes'
        searchPlaceholder='Search volumes'
      />
    </RuntimeInventoryPage>
  )
}
