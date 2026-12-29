import { requireAdmin } from '@/server/auth/authorization'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { readCleanUpSettings } from '@/server/platform/docker-clean-up'

export const getDockerCleanUpPageData = async () => {
  await requireAdmin()
  return readOrchestratorPage(readCleanUpSettings)
}
