import { HostPageEntry } from '@/features/virtual-machines/hosts/host-page-entry'
import { requireFeature } from '@/server/orchestrator/features'

export default async function VirtualMachineHostPage({ params }: { params: Promise<{ hostId: string }> }) {
  await requireFeature('feature.virtual-machines')
  return <HostPageEntry params={params} />
}
