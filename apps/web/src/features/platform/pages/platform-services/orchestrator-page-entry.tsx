import { OrchestratorServicePage } from '@/features/platform/services/infrastructure-service-page'
import { loadOrchestratorServicePageData } from './page-data.server'

export const OrchestratorServicePageEntry = async () => (
  <OrchestratorServicePage {...await loadOrchestratorServicePageData()} />
)
