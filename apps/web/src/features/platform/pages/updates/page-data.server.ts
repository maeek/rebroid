import { requireAdmin } from '@/server/auth/authorization'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { readReleaseStatus } from '@/server/platform/release-status'

export const getUpdatesPageData = async () => {
  await requireAdmin()
  return readOrchestratorPage(readReleaseStatus)
}
