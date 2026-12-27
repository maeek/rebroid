import { listPlatformContainersGridAction } from '@/server/orchestrator/platform/container-actions'
import {
  RuntimeContainersPageClient,
  RuntimeContainersPageLoading
} from '../../components/runtime-containers-page-client'
import { runtimeInventoryPageEntry } from '../runtime-inventory-page-entry'

export const RuntimeContainersPageEntry = runtimeInventoryPageEntry({
  resource: 'containers',
  read: listPlatformContainersGridAction,
  Page: RuntimeContainersPageClient,
  Loading: RuntimeContainersPageLoading
})
