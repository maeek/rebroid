import 'server-only'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { areHostPagesOn } from '@/shared/model/features/host-features'
import { defaultLocalHostName, isLocalDockerHost } from '@/shared/model/platform/docker-host'
import { orchestratorVirtualMachinesClient } from './client'
import type { ShellHosts } from '@/shared/model/hosts/host-colors-context'

const localNameOf = (hosts: readonly { id: string; name: string }[]) => {
  const name = hosts.find(({ id }) => isLocalDockerHost(id))?.name
  return name && name !== defaultLocalHostName ? name : null
}

/**
 * The colour of every agent, for the shell of any signed-in account, and which of them it may open. It says nothing
 * else about them, and an answer that fails only leaves the names without a colour and a link.
 */
export const readShellHosts = async ({ isPlatformAdmin }: { isPlatformAdmin: boolean }): Promise<ShellHosts> => {
  try {
    const [hosts, features] = await Promise.all([
      orchestratorVirtualMachinesClient.listHosts(),
      isPlatformAdmin ? loadFeatureFlags() : null
    ])
    const mayOpen = isPlatformAdmin && areHostPagesOn(key => isFeatureEffective(features, key))
    return {
      // Rebroid's own is known to Docker also where no libvirt runs beside it. It has no page there.
      colors: { local: 'blue', ...Object.fromEntries(hosts.map(({ id, color }) => [id, color])) },
      openable: mayOpen ? hosts.map(({ id }) => id) : [],
      localName: isPlatformAdmin ? localNameOf(hosts) : null
    }
  } catch {
    return { colors: {}, openable: [] }
  }
}
