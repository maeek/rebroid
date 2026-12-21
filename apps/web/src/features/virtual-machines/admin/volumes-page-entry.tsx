import { Suspense } from 'react'
import { loadVolumesPageData } from './inventory-page-data.server'
import { VolumesPageClient } from './volumes-page-client'
import { VolumesPageLoading } from './volumes-page-loading'
import type { PoolView } from './inventory-model'

type PoolPageProps = { hostId: string; poolUuid: string; view?: PoolView }

const VolumesPageContent = async ({ hostId, poolUuid, view }: PoolPageProps) => {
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

export const VolumesPageEntry = ({ hostId, poolUuid, view = 'overview' }: PoolPageProps) => (
  <Suspense fallback={<VolumesPageLoading view={view} />}>
    <VolumesPageContent
      hostId={hostId}
      poolUuid={poolUuid}
      view={view}
    />
  </Suspense>
)
