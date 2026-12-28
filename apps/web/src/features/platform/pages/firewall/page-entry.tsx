import { requireAdmin } from '@/server/auth/authorization'
import { OrchestratorPageBoundary } from '@/server/orchestrator/orchestrator-page-boundary'
import { FirewallPageClient } from './page-client'
import { loadFirewallPageData } from './page-data.server'

export const FirewallPageEntry = async () => {
  await requireAdmin()

  return (
    <OrchestratorPageBoundary
      load={loadFirewallPageData}
      fallback={requestId => <FirewallPageClient requestId={requestId} />}
    >
      {data => <FirewallPageClient {...data} />}
    </OrchestratorPageBoundary>
  )
}
