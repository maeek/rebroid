import { EgressGatewaysPageEntry } from '@/features/platform/pages/egress-gateways/page-entry'
import { requireFeature } from '@/server/orchestrator/features'

export default async function EgressGatewaysPage() {
  await requireFeature('feature.egress-gateways')
  return <EgressGatewaysPageEntry />
}
