import { NetworksPageEntry } from '@/features/virtual-machines/admin/networks-page-entry'
import { requireFeature } from '@/server/orchestrator/features'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/virtual-machines/networks')

export default async function NetworksPage({ searchParams }: { searchParams: Promise<{ host?: string | string[] }> }) {
  await requireFeature('feature.virtual-machines')
  const { host } = await searchParams
  return <NetworksPageEntry host={typeof host === 'string' ? host : undefined} />
}
