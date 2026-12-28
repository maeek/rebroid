import { loadVolumesPageData } from './inventory-page-data.server'
import { VolumesPageClient } from './volumes-page-client'
import type { PoolView } from './inventory-model'

type PoolPageProps = { hostId: string; poolUuid: string; view?: PoolView }

export const VolumesPageEntry = async ({ hostId, poolUuid, view = 'overview' }: PoolPageProps) => {
  const result = await loadVolumesPageData(hostId, poolUuid)
  return 'requestId' in result ? (
    <VolumesPageClient
      poolUuid={poolUuid}
      view={view}
      requestId={result.requestId}
    />
  ) : (
    <VolumesPageClient
      data={result}
      poolUuid={poolUuid}
      view={view}
    />
  )
}
