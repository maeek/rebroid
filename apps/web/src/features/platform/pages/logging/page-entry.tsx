import { requireAdmin } from '@/server/auth/authorization'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { readLogLevelSettings } from '@/server/platform/log-level-settings'
import { streamed } from '@/server/streamed'
import { LoggingPageClient } from './page-client'

export default async function LoggingPageEntry() {
  await requireAdmin()
  return <LoggingPageClient source={await streamed(readOrchestratorPage(readLogLevelSettings))} />
}
