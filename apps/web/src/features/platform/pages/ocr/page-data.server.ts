import { getRequiredServerOrchestratorUiSettings } from '@/server/orchestrator/get-server-ui-settings'
import { loadServiceContainers } from '@/server/orchestrator/platform/service-containers'
import type { OrchestratorHealth } from '@/shared/contracts/diagnostics'

export const loadOcrPageData = async (health: OrchestratorHealth) => {
  const services = getRequiredServerOrchestratorUiSettings().then(settings => settings.services)
  const [{ ocr }, containers] = await Promise.all([
    services,
    loadServiceContainers(health, { settings: services.then(settings => ({ ocr: settings.ocr })) })
  ])

  return {
    initialHealth: health.services.ocr,
    initialSettings: ocr,
    container: containers.ocr
  }
}
