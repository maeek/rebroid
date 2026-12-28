import { EgressGatewaysPageClient } from './page-client'
import { loadEgressGatewaysPageData } from './page-data.server'

export const EgressGatewaysPageEntry = async () => <EgressGatewaysPageClient {...await loadEgressGatewaysPageData()} />
