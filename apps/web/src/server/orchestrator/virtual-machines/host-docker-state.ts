import 'server-only'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { orchestratorPlatformClient } from '@/server/orchestrator/platform/client'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import type { DockerHost } from '@/shared/contracts/platform'
import type { VirtualMachineHost } from '@/shared/contracts/virtual-machines'

type HostState = VirtualMachineHost['state']

/** What the agent and the Docker engine of a host say. An SSH host has neither, so it keeps its state. */
export const dockerHostState = (host: VirtualMachineHost, engine: DockerHost | undefined): HostState => {
  if (!host.enabled || host.kind === 'ssh') return host.state
  if (engine && (host.agent || host.kind === 'local'))
    return {
      state: engine.state,
      ...(engine.since && { since: engine.since }),
      ...(engine.reason && { reason: { code: 'docker', message: engine.reason } })
    }
  // It serves no Docker, which the host's page says.
  if (host.agent) return { state: 'connected' }
  if (host.kind === 'local') return host.state
  if (host.openEnrolment) return { state: 'not-enrolled' }
  return {
    state: 'unreachable',
    reason: { code: 'agent-disconnected', message: 'The agent is not connected.' }
  }
}

/**
 * Hosts as the console shows them. The orchestrator's state is that of libvirt, which it follows on no host while
 * virtual machines are off, and not on an agent whose own are; what is left to a host then is its Docker engine.
 */
export const withShownState = async (hosts: VirtualMachineHost[]): Promise<VirtualMachineHost[]> => {
  const features = await loadFeatureFlags()
  const virtualMachines = isFeatureEffective(features, 'feature.virtual-machines')
  const showsDocker = (host: VirtualMachineHost) => !virtualMachines || !host.virtualMachines
  if (!hosts.some(showsDocker)) return hosts
  const engines = isFeatureEffective(features, 'feature.docker')
    ? await orchestratorPlatformClient.listDockerHosts()
    : []
  return hosts.map(host =>
    showsDocker(host)
      ? {
          ...host,
          state: dockerHostState(
            host,
            engines.find(({ id }) => id === host.id)
          )
        }
      : host
  )
}
