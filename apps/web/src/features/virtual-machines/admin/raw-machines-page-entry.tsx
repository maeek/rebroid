import { Suspense } from 'react'
import { RawMachinesPageClient } from './raw-machines-page-client'
import { loadRawMachinesPageData } from './raw-machines-page-data.server'
import { RawMachinesPageLoading } from './raw-machines-page-loading'

const RawMachinesPageContent = async () => <RawMachinesPageClient {...await loadRawMachinesPageData()} />

export const RawMachinesPageEntry = () => (
  <Suspense fallback={<RawMachinesPageLoading />}>
    <RawMachinesPageContent />
  </Suspense>
)
