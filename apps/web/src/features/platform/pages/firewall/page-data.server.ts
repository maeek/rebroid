import { listUsernamesById } from '@/server/auth/user-queries'
import { listVisibleApplications } from '@/server/orchestrator/applications/application-list-query'
import { getRequiredServerOrchestratorUiSettings } from '@/server/orchestrator/get-server-ui-settings'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { streamServiceContainer, streamServiceHealth } from '@/server/orchestrator/platform/service-streams'
import { orchestratorSettingsClient } from '@/server/orchestrator/settings/client'
import { streamed } from '@/server/streamed'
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
  const settingsRead = readOrchestratorPage(getRequiredServerOrchestratorUiSettings)
  // The connection can be changed while the rest is still being read.
  const [settings, health, policies, container] = await Promise.all([
    settingsRead,
    streamServiceHealth(healthRequest, 'firewall'),
    streamed(readOrchestratorPage(loadFirewallPolicies)),
    streamServiceContainer(healthRequest, 'firewall', {
      settings: settingsRead.then(read => (read.ok ? { firewall: read.data.services.firewall } : {}))
    })
  ])

  return {
    health,
    initialSettings: settings.ok ? settings.data.services.firewall : undefined,
    container,
    policies,
    requestId: settings.ok ? undefined : settings.failure.requestId
  }
}
