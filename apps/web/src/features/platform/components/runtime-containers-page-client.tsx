'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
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
  const t = useTranslations('platform')
  const columns = useMemo(() => createContainerColumns(t, { showManaged: false }), [t])
  return (
    <RuntimeInventoryPage resource='containers'>
      <RuntimeInventoryLoadingSection
        actionLabels={[t('containers.stopSelected'), t('inventory.removeSelected')]}
        columns={columns}
        searchScope='containers'
        searchPlaceholder={t('inventory.search.containers')}
      />
    </RuntimeInventoryPage>
  )
}
