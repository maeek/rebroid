import 'server-only'
import { orchestratorVirtualMachinesClient } from './client'
import type { HostColors } from '@/shared/model/hosts/host-colors-context'

/**
 * The colour of every agent, for the shell of any signed-in account. It says nothing else about them, and an answer that
 * fails only leaves the names without a colour.
 */
export const readHostColors = async (): Promise<HostColors> => {
  try {
    const hosts = await orchestratorVirtualMachinesClient.listHosts()
    // Rebroid's own is known to Docker also where no libvirt runs beside it.
    return { local: 'blue', ...Object.fromEntries(hosts.map(({ id, color }) => [id, color])) }
  } catch {
    return {}
  }
}
