import { readPlatformVolumesGrid } from '@/server/orchestrator/platform/volume-reads'
import { RuntimeVolumesPageClient, RuntimeVolumesPageLoading } from '../../components/runtime-volumes-page-client'
import { runtimeInventoryPageEntry } from '../runtime-inventory-page-entry'

export const RuntimeVolumesPageEntry = runtimeInventoryPageEntry({
  resource: 'volumes',
  read: readPlatformVolumesGrid,
  Page: RuntimeVolumesPageClient,
  Loading: RuntimeVolumesPageLoading
})
