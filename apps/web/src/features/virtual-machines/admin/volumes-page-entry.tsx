import type { ReactNode } from 'react'
import { loadVolumesPageData } from './inventory-page-data.server'
import { VolumesPageFrame } from './volumes-page-frame'

/** The storage pool's page around its sections, read once and kept while they change. */
export const VolumesPageEntry = async ({
  hostId,
  poolUuid,
  children
}: {
  hostId: string
  poolUuid: string
  children: ReactNode
}) => {
  const result = await loadVolumesPageData(hostId, poolUuid)
  return (
    <>
      {'requestId' in result ? (
        <VolumesPageFrame
          poolUuid={poolUuid}
          requestId={result.requestId}
        />
      ) : (
        <VolumesPageFrame
          data={result}
          poolUuid={poolUuid}
        />
      )}
      {children}
    </>
  )
}
