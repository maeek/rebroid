import { readPlatformVolumes } from '@/server/orchestrator/platform/inventory-reads'
import { RuntimeVolumesPageClient } from '../../components/runtime-volumes-page-client'
import { runtimeInventoryPageEntry } from '../runtime-inventory-page-entry'

export const RuntimeVolumesPageEntry = runtimeInventoryPageEntry({
  read: readPlatformVolumes,
  Page: RuntimeVolumesPageClient
})
