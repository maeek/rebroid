import { HostsPageEntry } from '@/features/virtual-machines/hosts/hosts-page-entry'
import { requireAnyFeature } from '@/server/orchestrator/features'
import { hostFeatures } from '@/shared/model/features/host-features'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/hosts')

export default async function HostsPage() {
  await requireAnyFeature(hostFeatures)
  return <HostsPageEntry />
}
