import { requireAdmin } from '@/server/auth/authorization'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { readLogLevelSettings } from '@/server/platform/log-level-settings'

export const getLoggingPageData = async () => {
  await requireAdmin()
  return readOrchestratorPage(readLogLevelSettings)
}
