import { loadStoragePoolsPageData } from './inventory-page-data.server'
import { StoragePoolsPageClient } from './storage-pools-page-client'

export const StoragePoolsPageEntry = async ({ host }: { host?: string }) => (
  <StoragePoolsPageClient
    {...await loadStoragePoolsPageData()}
    host={host}
  />
)
