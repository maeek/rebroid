import { HostPageEntry } from '@/features/virtual-machines/hosts/host-page-entry'
import { requireFeature } from '@/server/orchestrator/features'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/virtual-machines/hosts/[hostId]')

export default async function VirtualMachineHostPage({ params }: { params: Promise<{ hostId: string }> }) {
  await requireFeature('feature.virtual-machines')
  return <HostPageEntry params={params} />
}
