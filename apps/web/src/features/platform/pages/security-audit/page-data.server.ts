import { requireAdmin } from '@/server/auth/authorization'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { orchestratorSecurityAuditClient } from '@/server/orchestrator/security-audit/client'
import { streamed } from '@/server/streamed'

export const loadSecurityAuditPageData = async () => {
  await requireAdmin()
  return streamed(readOrchestratorPage(() => orchestratorSecurityAuditClient.run()))
}
