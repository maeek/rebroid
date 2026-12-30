import { getRequiredServerOrchestratorUiSettings } from '@/server/orchestrator/get-server-ui-settings'
import { streamServiceContainer, streamServiceHealth } from '@/server/orchestrator/platform/service-streams'
import type { OrchestratorHealth } from '@/shared/contracts/diagnostics'

export const loadOcrPageData = async (healthRequest: Promise<OrchestratorHealth>) => {
  const settings = getRequiredServerOrchestratorUiSettings().then(({ services }) => ({ ocr: services.ocr }))
  const [{ ocr }, health, container] = await Promise.all([
    settings,
    streamServiceHealth(healthRequest, 'ocr'),
    streamServiceContainer(healthRequest, 'ocr', { settings })
  ])
  return { health, initialSettings: ocr, container }
}
