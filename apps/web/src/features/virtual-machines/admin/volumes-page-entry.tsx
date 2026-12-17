import { Suspense } from 'react'
import { loadVolumesPageData } from './inventory-page-data.server'
import { VolumesPageClient } from './volumes-page-client'
import { VolumesPageLoading } from './volumes-page-loading'

const VolumesPageContent = async ({ hostId, poolUuid }: { hostId: string; poolUuid: string }) => {
  const result = await loadVolumesPageData(hostId, poolUuid)
  return 'requestId' in result ? (
    <VolumesPageClient
      poolUuid={poolUuid}
      requestId={result.requestId}
    />
  ) : (
    <VolumesPageClient
      data={result}
      poolUuid={poolUuid}
    />
  )
}

export const VolumesPageEntry = ({ hostId, poolUuid }: { hostId: string; poolUuid: string }) => (
  <Suspense fallback={<VolumesPageLoading />}>
    <VolumesPageContent
      hostId={hostId}
      poolUuid={poolUuid}
    />
  </Suspense>
)
