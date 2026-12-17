import { HostsPageEntry } from '@/features/virtual-machines/hosts/hosts-page-entry'
import { requireFeature } from '@/server/orchestrator/features'

export default async function VirtualMachineHostsPage() {
  await requireFeature('feature.virtual-machines')
  return <HostsPageEntry />
}
