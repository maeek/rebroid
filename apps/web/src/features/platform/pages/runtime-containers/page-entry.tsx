import { listPlatformContainersGridAction } from '@/server/orchestrator/platform/container-actions'
import { RuntimeContainersPageClient } from '../../components/runtime-containers-page-client'
import { runtimeInventoryPageEntry } from '../runtime-inventory-page-entry'

export const RuntimeContainersPageEntry = runtimeInventoryPageEntry({
  read: listPlatformContainersGridAction,
  Page: RuntimeContainersPageClient
})
