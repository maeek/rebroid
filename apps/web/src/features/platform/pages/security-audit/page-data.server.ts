import { requireAdmin } from '@/server/auth/authorization'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { orchestratorSecurityAuditClient } from '@/server/orchestrator/security-audit/client'

export const loadSecurityAuditPageData = async () => {
  await requireAdmin()
  const audit = await readOrchestratorPage(() => orchestratorSecurityAuditClient.run())
  return audit.ok ? { audit: audit.data } : { audit: null, requestId: audit.failure.requestId }
}
