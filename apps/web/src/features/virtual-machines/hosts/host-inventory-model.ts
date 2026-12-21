import type {
  VirtualMachineNetwork,
  VirtualMachineStoragePoolList,
  VirtualMachineSummary
} from '@/shared/contracts/virtual-machines'

type Pool = VirtualMachineStoragePoolList['pools'][number]

export type MachineStateGroup = 'running' | 'paused' | 'off' | 'crashed' | 'other'

const machineGroups: Record<VirtualMachineSummary['state'], MachineStateGroup> = {
  running: 'running',
  blocked: 'running',
  paused: 'paused',
  suspended: 'paused',
  'shutting-down': 'off',
  shutoff: 'off',
  crashed: 'crashed',
  unknown: 'other'
}

export const machineStateGroups: readonly MachineStateGroup[] = ['running', 'paused', 'off', 'crashed', 'other']

const countBy = <Key extends string>(keys: readonly Key[], values: readonly Key[]) => {
  const counts = Object.fromEntries(keys.map(key => [key, 0])) as Record<Key, number>
  for (const value of values) counts[value] += 1
  return counts
}

/** A host's machines counted by state, with the vCPUs and memory the running ones hold. */
export const machineSummary = (machines: readonly VirtualMachineSummary[]) => {
  const running = machines.filter(machine => machineGroups[machine.state] === 'running')
  return {
    total: machines.length,
    counts: countBy(
      machineStateGroups,
      machines.map(machine => machineGroups[machine.state])
    ),
    runningVcpus: running.reduce((total, machine) => total + (machine.vcpus ?? 0), 0),
    runningMemoryBytes: running.reduce((total, machine) => total + (machine.memoryBytes ?? 0), 0)
  }
}

/** A host's networks counted by state and forward mode. */
export const networkSummary = (networks: readonly VirtualMachineNetwork[]) => {
  const forwards = new Map<string, number>()
  for (const network of networks) {
    const mode = network.forward ?? 'isolated'
    forwards.set(mode, (forwards.get(mode) ?? 0) + 1)
  }
  return {
    total: networks.length,
    active: networks.filter(network => network.state === 'active').length,
    autostart: networks.filter(network => network.autostart).length,
    forwards: [...forwards.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  }
}

export type PoolStateGroup = 'running' | 'degraded' | 'inactive'

/** A host's storage pools counted by state, with their allocation against their total capacity. */
export const poolSummary = (pools: readonly Pool[]) => {
  const groupOf = (pool: Pool): PoolStateGroup => {
    if (pool.state === 'running' || pool.state === 'building') return 'running'
    if (pool.state === 'inactive') return 'inactive'
    return 'degraded'
  }
  return {
    total: pools.length,
    counts: countBy<PoolStateGroup>(['running', 'degraded', 'inactive'], pools.map(groupOf)),
    allocationBytes: pools.reduce((total, pool) => total + pool.allocationBytes, 0),
    capacityBytes: pools.reduce((total, pool) => total + pool.capacityBytes, 0)
  }
}

export type AttentionItem =
  | { kind: 'machine'; problem: 'crashed' | 'warning'; machine: VirtualMachineSummary; message?: string }
  | { kind: 'network'; problem: 'inactiveAutostart' | 'warning'; network: VirtualMachineNetwork; message?: string }
  | {
      kind: 'pool'
      problem: 'degraded' | 'inaccessible' | 'inactiveAutostart' | 'warning'
      pool: Pool
      message?: string
    }

/** At most this many problems show on the host page; the lists hold the rest. */
export const attentionLimit = 10

/** What on a host needs an administrator: crashed machines, broken pools and networks that did not start. */
export const attentionItems = ({
  machines,
  networks,
  pools
}: {
  machines: readonly VirtualMachineSummary[]
  networks: readonly VirtualMachineNetwork[]
  pools: readonly Pool[]
}): AttentionItem[] => {
  const items: AttentionItem[] = []
  for (const machine of machines) {
    if (machine.state === 'crashed') items.push({ kind: 'machine', problem: 'crashed', machine })
    else if (machine.warning)
      items.push({ kind: 'machine', problem: 'warning', machine, message: machine.warning.message })
  }
  for (const pool of pools) {
    if (pool.state === 'degraded' || pool.state === 'inaccessible')
      items.push({ kind: 'pool', problem: pool.state, pool })
    else if (pool.state === 'inactive' && pool.autostart)
      items.push({ kind: 'pool', problem: 'inactiveAutostart', pool })
    else if (pool.warning) items.push({ kind: 'pool', problem: 'warning', pool, message: pool.warning.message })
  }
  for (const network of networks) {
    if (network.state === 'inactive' && network.autostart)
      items.push({ kind: 'network', problem: 'inactiveAutostart', network })
    else if (network.warning)
      items.push({ kind: 'network', problem: 'warning', network, message: network.warning.message })
  }
  return items
}
