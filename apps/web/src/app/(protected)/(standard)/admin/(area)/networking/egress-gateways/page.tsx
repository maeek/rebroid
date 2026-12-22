import { EgressGatewaysPageEntry } from '@/features/platform/pages/egress-gateways/page-entry'
import { requireFeature } from '@/server/orchestrator/features'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/networking/egress-gateways')

export default async function EgressGatewaysPage() {
  await requireFeature('feature.egress-gateways')
  return <EgressGatewaysPageEntry />
}
