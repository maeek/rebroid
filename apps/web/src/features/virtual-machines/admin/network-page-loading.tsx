'use client'

import { NetworkPageClient } from './network-page-client'
import type { NetworkView } from './network-model'

export const NetworkPageLoading = ({ view = 'overview' }: { view?: NetworkView } = {}) => (
  <NetworkPageClient
    loading
    view={view}
  />
)
