import { readPlatformVolumesGrid } from '@/server/orchestrator/platform/volume-reads'
import { RuntimeVolumesPageClient } from '../../components/runtime-volumes-page-client'
import { runtimeInventoryPageEntry } from '../runtime-inventory-page-entry'

export const RuntimeVolumesPageEntry = runtimeInventoryPageEntry({
  read: readPlatformVolumesGrid,
  Page: RuntimeVolumesPageClient
})
