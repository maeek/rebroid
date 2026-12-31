'use client'

import { useInventoryPage, type InventorySource } from '../hooks/use-inventory-page'
import { RuntimeInventoryPage } from './runtime-inventory-page'
import { RuntimeVolumesSection } from './runtime-volumes-section'
import type { PlatformVolume } from '@/shared/contracts/platform'

export const RuntimeVolumesPageClient = ({ source }: { source?: InventorySource<PlatformVolume> }) => {
  const page = useInventoryPage('volumes', source)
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
