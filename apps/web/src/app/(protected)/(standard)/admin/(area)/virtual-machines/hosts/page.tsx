import { HostsPageEntry } from '@/features/virtual-machines/hosts/hosts-page-entry'
import { requireFeature } from '@/server/orchestrator/features'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/virtual-machines/hosts')

export default async function VirtualMachineHostsPage() {
  await requireFeature('feature.virtual-machines')
  return <HostsPageEntry />
}
