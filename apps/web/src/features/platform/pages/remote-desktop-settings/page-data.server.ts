import { requireAdmin } from '@/server/auth/authorization'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { readRemoteDesktopSettings } from '@/server/platform/remote-desktop-settings'

export const getRemoteDesktopSettingsPageData = async () => {
  await requireAdmin()
  return readOrchestratorPage(readRemoteDesktopSettings)
}
