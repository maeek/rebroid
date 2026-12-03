import { FirewallPageEntry } from '@/features/platform/pages/firewall/page-entry'
import { requireFeature } from '@/server/orchestrator/features'

export default async function FirewallPage() {
  await requireFeature('feature.firewall')
  return <FirewallPageEntry />
}
