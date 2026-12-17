import { Suspense } from 'react'
import { loadNetworksPageData } from './inventory-page-data.server'
import { NetworksPageClient } from './networks-page-client'
import { NetworksPageLoading } from './networks-page-loading'

const NetworksPageContent = async ({ host }: { host?: string }) => (
  <NetworksPageClient
    {...await loadNetworksPageData()}
    host={host}
  />
)

export const NetworksPageEntry = ({ host }: { host?: string }) => (
  <Suspense fallback={<NetworksPageLoading />}>
    <NetworksPageContent host={host} />
  </Suspense>
)
