import { NetworksPageEntry } from '@/features/virtual-machines/admin/networks-page-entry'
import { requireFeature } from '@/server/orchestrator/features'

export default async function NetworksPage({ searchParams }: { searchParams: Promise<{ host?: string | string[] }> }) {
  await requireFeature('feature.virtual-machines')
  const { host } = await searchParams
  return <NetworksPageEntry host={typeof host === 'string' ? host : undefined} />
}
