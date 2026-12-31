'use client'

import { useInventoryPage, type InventorySource } from '../hooks/use-inventory-page'
import { CheckUpdatesButton } from './check-updates-button'
import { RuntimeContainersSection } from './runtime-containers-section'
import { RuntimeInventoryPage } from './runtime-inventory-page'
import type { PlatformContainer } from '@/shared/contracts/platform'

export const RuntimeContainersPageClient = ({ source }: { source?: InventorySource<PlatformContainer> }) => {
  const page = useInventoryPage('containers', source)
  return (
    <RuntimeInventoryPage
      resource='containers'
      page={page}
      actions={
        <CheckUpdatesButton
          resource='containers'
          onChecked={page.refresh.onRefresh}
        />
      }
    >
      <RuntimeContainersSection {...page.list} />
    </RuntimeInventoryPage>
  )
}

export const RuntimeContainersPageLoading = () => <RuntimeContainersPageClient />
