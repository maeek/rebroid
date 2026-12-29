'use client'

import { useInventoryPage, type InventorySource } from '../hooks/use-inventory-page'
import { RuntimeInventoryPage } from './runtime-inventory-page'
import { RuntimeVolumesSection } from './runtime-volumes-section'
import type { PlatformVolumesGridResult } from '@/shared/contracts/platform'

const noVolumes: PlatformVolumesGridResult = {
  items: [],
  hosts: [],
  unavailableHosts: [],
  summary: { orphanedCount: 0, orphanedBytes: 0, measuringCount: 0 },
  facets: { drivers: [], applications: [], applicationNames: {} }
}

export const RuntimeVolumesPageClient = ({ source }: { source?: InventorySource<PlatformVolumesGridResult> }) => {
  const page = useInventoryPage('volumes', source, noVolumes)
  return (
    <RuntimeInventoryPage
      resource='volumes'
      page={page}
    >
      <RuntimeVolumesSection {...page.list} />
    </RuntimeInventoryPage>
  )
}

export const RuntimeVolumesPageLoading = () => <RuntimeVolumesPageClient />
