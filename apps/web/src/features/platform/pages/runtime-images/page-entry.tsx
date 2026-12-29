import { listPlatformImagesGridAction } from '@/server/orchestrator/platform/image-actions'
import { RuntimeImagesPageClient } from '../../components/runtime-images-page-client'
import { runtimeInventoryPageEntry } from '../runtime-inventory-page-entry'

export const RuntimeImagesPageEntry = runtimeInventoryPageEntry({
  read: listPlatformImagesGridAction,
  Page: RuntimeImagesPageClient
})
