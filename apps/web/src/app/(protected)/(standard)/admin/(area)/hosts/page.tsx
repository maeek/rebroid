import { HostsPageEntry } from '@/features/virtual-machines/hosts/hosts-page-entry'
import { requireHostPages } from '@/server/orchestrator/features'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/hosts')

export default async function HostsPage() {
  await requireHostPages()
  return <HostsPageEntry />
}
