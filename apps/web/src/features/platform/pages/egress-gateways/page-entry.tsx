import { Suspense } from 'react'
import { EgressGatewaysPageClient } from './page-client'
import { loadEgressGatewaysPageData } from './page-data.server'
import { EgressGatewaysPageLoading } from './page-loading'

const EgressGatewaysPageContent = async () => <EgressGatewaysPageClient {...await loadEgressGatewaysPageData()} />

export const EgressGatewaysPageEntry = () => (
  <Suspense fallback={<EgressGatewaysPageLoading />}>
    <EgressGatewaysPageContent />
  </Suspense>
)
