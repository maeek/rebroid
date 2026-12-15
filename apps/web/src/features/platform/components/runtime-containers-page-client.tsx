'use client'

import { useMemo } from 'react'
import { useInventoryRefresh } from '@/hooks/use-router-refresh'
import { RuntimeContainersSection } from './runtime-containers-section'
import { createContainerColumns } from './runtime-containers-table-parts'
import { RuntimeInventoryLoadingSection } from './runtime-inventory-loading-section'
import { RuntimeInventoryPage } from './runtime-inventory-page'
import type { PlatformContainersGridResult, PlatformContainersGridQuery } from '@/shared/contracts/platform'

export const RuntimeContainersPageClient = ({
  containersGrid,
  gridQuery
}: {
  containersGrid: PlatformContainersGridResult
  gridQuery: PlatformContainersGridQuery
}) => {
  const refresh = useInventoryRefresh(containersGrid)

  return (
    <RuntimeInventoryPage
      resource='containers'
      refresh={refresh}
    >
      <RuntimeContainersSection
        containersGrid={containersGrid}
        gridQuery={gridQuery}
      />
    </RuntimeInventoryPage>
  )
}

export const RuntimeContainersPageLoading = () => {
  const columns = useMemo(() => createContainerColumns({ showManaged: false }), [])
  return (
    <RuntimeInventoryPage resource='containers'>
      <RuntimeInventoryLoadingSection
        actionLabels={['Stop selected', 'Remove selected']}
        columns={columns}
        searchScope='containers'
        searchPlaceholder='Search containers'
      />
    </RuntimeInventoryPage>
  )
}
