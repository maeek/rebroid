import { HostsPageEntry } from '@/features/virtual-machines/hosts/hosts-page-entry'
import { requireFeature } from '@/server/orchestrator/features'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/hosts')

export default async function HostsPage() {
  await requireFeature('feature.agents')
  return <HostsPageEntry />
}
