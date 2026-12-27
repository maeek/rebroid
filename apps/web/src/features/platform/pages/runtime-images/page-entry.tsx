import { listPlatformImagesGridAction } from '@/server/orchestrator/platform/image-actions'
import { RuntimeImagesPageClient, RuntimeImagesPageLoading } from '../../components/runtime-images-page-client'
import { runtimeInventoryPageEntry } from '../runtime-inventory-page-entry'

export const RuntimeImagesPageEntry = runtimeInventoryPageEntry({
  resource: 'images',
  read: listPlatformImagesGridAction,
  Page: RuntimeImagesPageClient,
  Loading: RuntimeImagesPageLoading
})
