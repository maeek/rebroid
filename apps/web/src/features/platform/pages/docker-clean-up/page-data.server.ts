import { requireAdmin } from '@/server/auth/authorization'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { readDockerHostChoices } from '@/server/orchestrator/platform/docker-hosts'
import { readCleanUpSettings } from '@/server/platform/docker-clean-up'

export const getDockerCleanUpPageData = async () => {
  await requireAdmin()
  return readOrchestratorPage(async () => {
    const [settings, hosts] = await Promise.all([readCleanUpSettings(), readDockerHostChoices()])
    return { settings, hosts }
  })
}
