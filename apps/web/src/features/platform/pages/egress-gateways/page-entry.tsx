import { EgressGatewaysPage } from './page-client'
import { loadEgressGatewaysPageData } from './page-data.server'

export const EgressGatewaysPageEntry = async () => <EgressGatewaysPage {...await loadEgressGatewaysPageData()} />
