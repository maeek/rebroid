import { getRequiredServerOrchestratorUiSettings } from '@/server/orchestrator/get-server-ui-settings'
import { loadServiceContainers } from '@/server/orchestrator/platform/service-containers'
import type { OrchestratorHealth } from '@/shared/contracts/diagnostics'

export const loadOcrPageData = async (healthRequest: Promise<OrchestratorHealth>) => {
  const services = getRequiredServerOrchestratorUiSettings().then(settings => settings.services)
  const [health, { ocr }, containers] = await Promise.all([
    healthRequest,
    services,
    healthRequest.then(answer =>
      loadServiceContainers(answer, { settings: services.then(settings => ({ ocr: settings.ocr })) })
    )
  ])

  return {
    initialHealth: health.services.ocr,
    initialSettings: ocr,
    container: containers.ocr
  }
}
