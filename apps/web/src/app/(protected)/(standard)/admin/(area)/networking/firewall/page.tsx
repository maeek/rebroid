import { FirewallPageEntry } from '@/features/platform/pages/firewall/page-entry'
import { requireFeature } from '@/server/orchestrator/features'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/networking/firewall')

export default async function FirewallPage() {
  await requireFeature('feature.firewall')
  return <FirewallPageEntry />
}
