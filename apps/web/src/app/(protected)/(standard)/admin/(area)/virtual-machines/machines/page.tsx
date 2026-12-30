import { RawMachinesPageEntry } from '@/features/virtual-machines/admin/raw-machines-page-entry'
import { requireFeature } from '@/server/orchestrator/features'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/virtual-machines/machines')

export default async function RawMachinesPage() {
  await requireFeature('feature.virtual-machines')
  return <RawMachinesPageEntry />
}
