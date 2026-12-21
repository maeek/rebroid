import { Suspense } from 'react'
import { NetworkPageClient } from './network-page-client'
import { loadNetworkPageData } from './network-page-data.server'
import { NetworkPageLoading } from './network-page-loading'
import type { NetworkView } from './network-model'

const NetworkPageContent = async ({ hostId, uuid, view }: { hostId: string; uuid: string; view: NetworkView }) => {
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

export const NetworkPageEntry = ({
  hostId,
  uuid,
  view = 'overview'
}: {
  hostId: string
  uuid: string
  view?: NetworkView
}) => (
  <Suspense fallback={<NetworkPageLoading view={view} />}>
    <NetworkPageContent
      hostId={hostId}
      uuid={uuid}
      view={view}
    />
  </Suspense>
)
