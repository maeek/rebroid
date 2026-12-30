import { loadStoragePoolsPageData } from './inventory-page-data.server'
import { StoragePoolsPageClient } from './storage-pools-page-client'

export const StoragePoolsPageEntry = async ({ host }: { host?: string }) => (
  <StoragePoolsPageClient
    source={await loadStoragePoolsPageData()}
    host={host}
  />
)
