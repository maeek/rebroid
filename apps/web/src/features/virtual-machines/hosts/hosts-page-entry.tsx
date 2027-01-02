import { unstable_rethrow } from 'next/navigation'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { readAgentCommand, readHosts } from '@/server/orchestrator/virtual-machines/reads'
import { streamed } from '@/server/streamed'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { dockerOnHosts } from '@/shared/model/features/host-features'
import { agentServiceChoices, agentServicesKey } from './agent-services'
import { HostsPageClient } from './hosts-page-client'
import type { AgentCommands } from './agent-command'

/** Only the Add dialog shows them, and it shows the real command once the host is added. */
const readCommands = async (): Promise<AgentCommands | null> => {
  try {
    return Object.fromEntries(
      await Promise.all(
        agentServiceChoices.map(
          async services => [agentServicesKey(services), await readAgentCommand(services)] as const
        )
      )
    )
  } catch (error) {
    unstable_rethrow(error)
    return null
  }
}

export const HostsPageEntry = async () => {
  const [hosts, commands, features] = await Promise.all([
    streamed(readOrchestratorPage(readHosts)),
    streamed(readCommands()),
    loadFeatureFlags()
  ])
  return (
    <HostsPageClient
      source={hosts}
      commands={commands}
      featureEnabled={isFeatureEffective(features, 'feature.virtual-machines')}
      {...dockerOnHosts(features?.features.find(({ key }) => key === 'feature.docker'))}
    />
  )
}
