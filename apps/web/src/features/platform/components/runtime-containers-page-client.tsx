'use client'

import { useInventoryPage, type InventorySource } from '../hooks/use-inventory-page'
import { CheckUpdatesButton } from './check-updates-button'
import { RuntimeContainersSection } from './runtime-containers-section'
import { RuntimeInventoryPage } from './runtime-inventory-page'
import type { PlatformContainersGridResult } from '@/shared/contracts/platform'

const noContainers: PlatformContainersGridResult = {
  items: [],
  hosts: [],
  unavailableHosts: [],
  orphanedCount: 0,
  facets: { states: [], projects: [], applications: [], images: [], networks: [], updates: [] }
}

export const RuntimeContainersPageClient = ({ source }: { source?: InventorySource<PlatformContainersGridResult> }) => {
  const page = useInventoryPage('containers', source, noContainers)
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
