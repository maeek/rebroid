import { Suspense } from 'react'
import { RawMachinePageClient } from './raw-machine-page-client'
import { loadRawMachinePageData } from './raw-machine-page-data.server'
import { RawMachinePageLoading } from './raw-machine-page-loading'

const RawMachinePageContent = async ({ hostId, uuid }: { hostId: string; uuid: string }) => (
  <RawMachinePageClient {...await loadRawMachinePageData(hostId, uuid)} />
)

export const RawMachinePageEntry = ({ hostId, uuid }: { hostId: string; uuid: string }) => (
  <Suspense fallback={<RawMachinePageLoading />}>
    <RawMachinePageContent
      hostId={hostId}
      uuid={uuid}
    />
  </Suspense>
)
