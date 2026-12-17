import { Suspense } from 'react'
import { loadStoragePoolsPageData } from './inventory-page-data.server'
import { StoragePoolsPageClient } from './storage-pools-page-client'
import { StoragePoolsPageLoading } from './storage-pools-page-loading'

const StoragePoolsPageContent = async ({ host }: { host?: string }) => (
  <StoragePoolsPageClient
    {...await loadStoragePoolsPageData()}
    host={host}
  />
)

export const StoragePoolsPageEntry = ({ host }: { host?: string }) => (
  <Suspense fallback={<StoragePoolsPageLoading />}>
    <StoragePoolsPageContent host={host} />
  </Suspense>
)
