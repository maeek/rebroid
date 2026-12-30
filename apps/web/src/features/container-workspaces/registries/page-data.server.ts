import 'server-only'
import { requireAdmin } from '@/server/auth/authorization'
import { readWorkspaceRegistries } from '@/server/orchestrator/container-workspaces/reads'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { streamed } from '@/server/streamed'

export const getRegistriesPageData = async () => {
  await requireAdmin()
  return streamed(readOrchestratorPage(readWorkspaceRegistries))
}
