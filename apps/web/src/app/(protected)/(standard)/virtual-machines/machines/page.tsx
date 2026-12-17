import { RawMachinesPageEntry } from '@/features/virtual-machines/admin/raw-machines-page-entry'
import { requireFeature } from '@/server/orchestrator/features'

export default async function RawMachinesPage() {
  await requireFeature('feature.virtual-machines')
  return <RawMachinesPageEntry />
}
