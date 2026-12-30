import { loadStoragePoolsPageData } from './inventory-page-data.server'
import { StoragePoolsPageClient } from './storage-pools-page-client'

export const StoragePoolsPageEntry = async () => <StoragePoolsPageClient source={await loadStoragePoolsPageData()} />
