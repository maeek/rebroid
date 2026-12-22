import { getOrchestratorBaseUrl } from '@/server/orchestrator/config'
import { getOrchestratorHealthSummaryAction } from '@/server/orchestrator/diagnostics/actions'
import { getRequiredServerOrchestratorUiSettings } from '@/server/orchestrator/get-server-ui-settings'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { readServiceContainers } from '@/server/orchestrator/platform/service-containers'
import { defaultOrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'

export const loadPlatformServicesPageData = async () => {
  const health = await readOrchestratorPage(getOrchestratorHealthSummaryAction)
  const checkedAt = health.ok ? new Date().toISOString() : undefined
  const fallbackSettings = { ...defaultOrchestratorUiSettings, orchestratorApiUrl: getOrchestratorBaseUrl() }
  let initialSettings = fallbackSettings
  let initialHealth = health.ok ? health.data : null
  let requestId = health.ok ? undefined : health.failure.requestId
  if (initialHealth?.services.orchestrator.ok) {
    const settings = await readOrchestratorPage(getRequiredServerOrchestratorUiSettings)
    if (settings.ok) initialSettings = settings.data
    else {
      initialHealth = null
      requestId = settings.failure.requestId
    }
  }
  const pendingContainers = initialHealth?.services.docker?.ok
    ? readServiceContainers(initialHealth, { settings: initialSettings.services })
    : undefined
  return { checkedAt, initialSettings, initialHealth, requestId, pendingContainers }
}

/** The orchestrator's own page does not depend on the connection settings, so it does not read them. */
export const loadOrchestratorServicePageData = async () => {
  const health = await readOrchestratorPage(getOrchestratorHealthSummaryAction)
  const apiUrl = getOrchestratorBaseUrl()
  if (!health.ok) return { initialHealth: null, requestId: health.failure.requestId, apiUrl }
  return {
    initialHealth: health.data,
    apiUrl,
    pendingContainers: health.data.services.docker?.ok
      ? readServiceContainers(health.data, { settings: defaultOrchestratorUiSettings.services })
      : undefined
  }
}
