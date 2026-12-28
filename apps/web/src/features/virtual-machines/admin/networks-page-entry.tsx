import { loadNetworksPageData } from './inventory-page-data.server'
import { NetworksPageClient } from './networks-page-client'

export const NetworksPageEntry = async ({ host }: { host?: string }) => (
  <NetworksPageClient
    {...await loadNetworksPageData()}
    host={host}
  />
)
