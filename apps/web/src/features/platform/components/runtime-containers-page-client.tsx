'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { useInventoryRefresh } from '@/hooks/use-router-refresh'
import { CheckUpdatesButton } from './check-updates-button'
import { RuntimeContainersSection } from './runtime-containers-section'
import { createContainerColumns } from './runtime-containers-table-parts'
import { RuntimeInventoryLoadingSection } from './runtime-inventory-loading-section'
import { RuntimeInventoryPage } from './runtime-inventory-page'
import type { PlatformContainersGridResult, PlatformContainersGridQuery } from '@/shared/contracts/platform'

export const RuntimeContainersPageClient = ({
  grid,
  gridQuery
}: {
  grid: PlatformContainersGridResult
  gridQuery: PlatformContainersGridQuery
}) => {
  const refresh = useInventoryRefresh(grid)

  return (
    <RuntimeInventoryPage
      resource='containers'
      refresh={refresh}
      actions={
        <CheckUpdatesButton
          resource='containers'
          onChecked={refresh.onRefresh}
        />
      }
    >
      <RuntimeContainersSection
        grid={grid}
        gridQuery={gridQuery}
      />
    </RuntimeInventoryPage>
  )
}

export const RuntimeContainersPageLoading = () => {
  const t = useTranslations('platform')
  const columns = useMemo(() => createContainerColumns(t, { showManaged: false }), [t])
  return (
    <RuntimeInventoryPage
      resource='containers'
      actions={<CheckUpdatesButton resource='containers' />}
    >
      <RuntimeInventoryLoadingSection
        resource='containers'
        columns={columns}
      />
    </RuntimeInventoryPage>
  )
}
