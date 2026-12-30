import { loadNetworksPageData } from './inventory-page-data.server'
import { NetworksPageClient } from './networks-page-client'

export const NetworksPageEntry = async ({ host }: { host?: string }) => (
  <NetworksPageClient
    source={await loadNetworksPageData()}
    host={host}
  />
)
