'use client'

import { useSearchParams } from 'next/navigation'
import { StoragePoolsPageClient } from './storage-pools-page-client'

export const StoragePoolsPageLoading = () => (
  <StoragePoolsPageClient host={useSearchParams().get('host') ?? undefined} />
)
