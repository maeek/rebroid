import { Suspense } from 'react'
import { RawMachinesPageClient } from './raw-machines-page-client'
import { loadRawMachinesPageData } from './raw-machines-page-data.server'
import { RawMachinesPageLoading } from './raw-machines-page-loading'

const RawMachinesPageContent = async ({ host }: { host?: string }) => (
  <RawMachinesPageClient
    {...await loadRawMachinesPageData()}
    host={host}
  />
)

export const RawMachinesPageEntry = ({ host }: { host?: string }) => (
  <Suspense fallback={<RawMachinesPageLoading />}>
    <RawMachinesPageContent host={host} />
  </Suspense>
)
