import { Suspense } from 'react'
import { NetworkPageClient } from './network-page-client'
import { loadNetworkPageData } from './network-page-data.server'
import { NetworkPageLoading } from './network-page-loading'

const NetworkPageContent = async ({ hostId, uuid }: { hostId: string; uuid: string }) => {
  const result = await loadNetworkPageData(hostId, uuid)
  return 'host' in result ? <NetworkPageClient data={result} /> : <NetworkPageClient requestId={result.requestId} />
}

export const NetworkPageEntry = ({ hostId, uuid }: { hostId: string; uuid: string }) => (
  <Suspense fallback={<NetworkPageLoading />}>
    <NetworkPageContent
      hostId={hostId}
      uuid={uuid}
    />
  </Suspense>
)
