import { readPlatformImages } from '@/server/orchestrator/platform/inventory-reads'
import { RuntimeImagesPageClient } from '../../components/runtime-images-page-client'
import { runtimeInventoryPageEntry } from '../runtime-inventory-page-entry'

export const RuntimeImagesPageEntry = runtimeInventoryPageEntry({
  read: readPlatformImages,
  Page: RuntimeImagesPageClient
})
