import { OrchestratorServicePage } from '@/features/platform/services/infrastructure-service-page'
import { getOrchestratorBaseUrl } from '@/server/orchestrator/config'
import { streamed } from '@/server/streamed'
import { loadOrchestratorServicePageData } from './page-data.server'

export const OrchestratorServicePageEntry = async () => (
  <OrchestratorServicePage
    apiUrl={getOrchestratorBaseUrl()}
    source={await streamed(loadOrchestratorServicePageData())}
  />
)
