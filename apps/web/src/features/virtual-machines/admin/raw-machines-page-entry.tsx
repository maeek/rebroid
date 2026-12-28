import { RawMachinesPageClient } from './raw-machines-page-client'
import { loadRawMachinesPageData } from './raw-machines-page-data.server'

export const RawMachinesPageEntry = async ({ host }: { host?: string }) => (
  <RawMachinesPageClient
    {...await loadRawMachinesPageData()}
    host={host}
  />
)
