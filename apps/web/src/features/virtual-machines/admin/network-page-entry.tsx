import { NetworkPageClient } from './network-page-client'
import { loadNetworkPageData } from './network-page-data.server'
import type { NetworkView } from './network-model'

export const NetworkPageEntry = async ({
  hostId,
  uuid,
  view = 'overview'
}: {
  hostId: string
  uuid: string
  view?: NetworkView
}) => {
  const result = await loadNetworkPageData(hostId, uuid, view)
  return 'host' in result ? (
    <NetworkPageClient
      data={result}
      view={view}
    />
  ) : (
    <NetworkPageClient requestId={result.requestId} />
  )
}
