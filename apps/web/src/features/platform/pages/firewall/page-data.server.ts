import { listUsernamesById } from '@/server/auth/user-queries'
import { listVisibleApplications } from '@/server/orchestrator/applications/application-list-query'
import { getRequiredServerOrchestratorUiSettings } from '@/server/orchestrator/get-server-ui-settings'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { loadServiceContainers } from '@/server/orchestrator/platform/service-containers'
import { orchestratorSettingsClient } from '@/server/orchestrator/settings/client'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import type { FirewallPolicyApplication } from '@/shared/contracts/application'
import type { OrchestratorHealth } from '@/shared/contracts/diagnostics'

const loadFirewallPolicies = async (): Promise<FirewallPolicyApplication[] | undefined> => {
  const manifest = await orchestratorSettingsClient.getFeatures()
  const enabled = isFeatureEffective(manifest, 'feature.firewall')
  if (!enabled) return undefined

  const [applications, usernames] = await Promise.all([listVisibleApplications(), listUsernamesById()])
  return applications.map(({ id, name, ownerUserId, status, network }) => ({
    id,
    name,
    ownerUserId,
    ownerUsername: ownerUserId ? usernames.get(ownerUserId) : undefined,
    status: { currentStatus: status.currentStatus },
    network: { policy: network.policy }
  }))
}

export const loadFirewallPageData = async (healthRequest: Promise<OrchestratorHealth>) => {
  const [health, settings, policies] = await Promise.all([
    healthRequest,
    readOrchestratorPage(getRequiredServerOrchestratorUiSettings),
    readOrchestratorPage(loadFirewallPolicies)
  ])
  const initialSettings = settings.ok ? settings.data.services.firewall : undefined
  const containers = initialSettings
    ? await loadServiceContainers(health, { settings: { firewall: initialSettings } })
    : {}

  return {
    initialHealth: health.services.firewall,
    initialSettings,
    container: containers.firewall,
    initialApplications: policies.ok ? policies.data : undefined,
    requestId: settings.ok ? undefined : settings.failure.requestId,
    policyFailure: policies.ok ? undefined : { requestId: policies.failure.requestId }
  }
}
