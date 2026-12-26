import 'server-only'
import { requireAdmin } from '@/server/auth/authorization'
import { readWorkspaceRegistries } from '@/server/orchestrator/container-workspaces/reads'

export const getRegistriesPageData = async () => {
  await requireAdmin()
  return readWorkspaceRegistries()
}
