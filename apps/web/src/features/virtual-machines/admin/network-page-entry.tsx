import type { ReactNode } from 'react'
import { loadNetworkPageData } from './network-page-data.server'
import { NetworkPageFrame } from './network-page-frame'

/** The network's page around its sections, read once and kept while they change. */
export const NetworkPageEntry = async ({
  hostId,
  uuid,
  children
}: {
  hostId: string
  uuid: string
  children: ReactNode
}) => {
  const result = await loadNetworkPageData(hostId, uuid)
  return (
    <>
      {'host' in result ? <NetworkPageFrame data={result} /> : <NetworkPageFrame requestId={result.requestId} />}
      {children}
    </>
  )
}
