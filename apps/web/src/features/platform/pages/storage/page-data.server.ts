import { requireAdmin } from '@/server/auth/authorization'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { readStorage } from '@/server/platform/storage'

export const getStoragePageData = async () => {
  await requireAdmin()
  return readOrchestratorPage(readStorage)
}
