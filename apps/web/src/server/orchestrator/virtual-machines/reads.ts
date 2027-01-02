import { metricRangeQuerySchema } from '@rebroid/core/contracts/metrics'
import { updateMachineDefinitionSchema } from '@rebroid/core/virtual-machines/definition'
import { pulsesRequestSchema } from '@rebroid/core/virtual-machines/stats'
import 'server-only'
import { z } from 'zod'
import { PublicActionError } from '@/server/errors/public-action-error'
import { parseRouteInput, routeResourceId } from '@/server/http/route-input'
import { orchestratorDiagnosticsClient } from '@/server/orchestrator/diagnostics/client'
import { listVirtualMachineAccounts } from '@/server/users/virtual-machine-owners'
import { vmHostHealth } from '@/shared/model/virtual-machines/vm-host-health'
import { authorizeHosts, authorizeVirtualMachines } from './caller'
import { orchestratorVirtualMachinesClient as client } from './client'
import { withShownState } from './host-docker-state'
import { machineTuningStorageClient } from './machine-tuning-storage-client'
import type { HostConsoleStates } from '@/shared/contracts/virtual-machine-host-console'
import type { VirtualMachineDetailRead, VirtualMachineNetworkMachine } from '@/shared/contracts/virtual-machines'
import type { AgentCommandQuery } from '@rebroid/core/virtual-machines/hosts'

const hostIdSchema = routeResourceId
const uuidSchema = z.uuid()

const hostId = (value: string) => parseRouteInput(hostIdSchema, value, 'Invalid host.')
const uuid = (value: string, message: string) => parseRouteInput(uuidSchema, value, message)

export const readMachines = async () => {
  const { caller } = await authorizeVirtualMachines('view')
  return client.listMachines(caller)
}

/** Every account and whether it can own machines, for administrators who give a machine another owner. */
export const readMachineAccounts = async () => {
  await authorizeVirtualMachines('admin')
  return listVirtualMachineAccounts()
}

/** The machine and its console setup. Hardware is part of the answer only for accounts that may view backend details. */
export const readMachine = async (hostIdParam: string, uuidParam: string): Promise<VirtualMachineDetailRead> => {
  const { caller, abilities } = await authorizeVirtualMachines('view')
  const host = hostId(hostIdParam)
  const machineUuid = uuid(uuidParam, 'Invalid machine.')
  const [{ host: status, machine }, console] = await Promise.all([
    client.getMachine(caller, host, machineUuid),
    client.getConsoleInfo(caller, host, machineUuid)
  ])
  const { disks, interfaces, graphics, ...summary } = machine
  return {
    host: status,
    machine: abilities.viewBackendDetails ? { ...summary, disks, interfaces, graphics } : summary,
    console
  }
}

/** The machine's console setup alone, for the console player; the scope check is the orchestrator's. */
export const readMachineConsoleInfo = async (hostIdParam: string, uuidParam: string) => {
  const { caller } = await authorizeVirtualMachines('view')
  return client.getConsoleInfo(caller, hostId(hostIdParam), uuid(uuidParam, 'Invalid machine.'))
}

/** What the machine's screen shows. It is what a console shows, so it takes the console's permission. */
export const readMachineScreenshot = async (hostIdParam: string, uuidParam: string, signal?: AbortSignal) => {
  const { caller } = await authorizeVirtualMachines('openConsole')
  return client.getScreenshot(caller, hostId(hostIdParam), uuid(uuidParam, 'Invalid machine.'), signal)
}

export const readMachineXml = async (hostIdParam: string, uuidParam: string) => {
  const { caller } = await authorizeVirtualMachines('viewBackendDetails')
  return client.getMachineXml(caller, hostId(hostIdParam), uuid(uuidParam, 'Invalid machine.'))
}

/** One sample of a machine's cumulative counters. The orchestrator limits the read to machines the caller may see. */
export const readMachineStats = async (hostIdParam: string, uuidParam: string) => {
  const { caller } = await authorizeVirtualMachines('view')
  return client.getMachineStats(caller, hostId(hostIdParam), uuid(uuidParam, 'Invalid machine.'))
}

/** What a machine used before, for the graphs on its page. */
export const readMachineMetrics = async (
  hostIdParam: string,
  uuidParam: string,
  query: { range?: string },
  signal?: AbortSignal
) => {
  const { caller } = await authorizeVirtualMachines('view')
  const { range } = parseRouteInput(metricRangeQuerySchema, query, 'Invalid range.')
  return client.getMachineMetrics(caller, hostId(hostIdParam), uuid(uuidParam, 'Invalid machine.'), range, signal)
}

/** Recent CPU and memory of the machines and hosts a list shows, for its live charts. */
export const readPulses = async (input: unknown) => {
  const { caller } = await authorizeVirtualMachines('view')
  const request = parseRouteInput(pulsesRequestSchema, input, 'Invalid machines.')
  if (request.machines.length === 0 && !request.hosts?.length) return { machines: [], hosts: [] }
  return client.getPulses(caller, request)
}

/** The stored definition for the hardware editor. Only for accounts that may view backend details. */
export const readMachineDefinition = async (hostIdParam: string, uuidParam: string) => {
  const { caller } = await authorizeVirtualMachines('viewBackendDetails')
  return client.getDefinition(caller, hostId(hostIdParam), uuid(uuidParam, 'Invalid machine.'))
}

/**
 * The domain XML a definition change would produce, without saving it. For administrators. A read, so it is served
 * as a route: a Server Action would hold up any navigation started while the host answers.
 */
export const previewMachineDefinition = async (hostIdParam: string, uuidParam: string, change: unknown) => {
  const { caller } = await authorizeVirtualMachines('admin')
  const input = parseRouteInput(updateMachineDefinitionSchema, change, 'Review the definition change and try again.')
  return client.previewDefinition(caller, hostId(hostIdParam), uuid(uuidParam, 'Invalid machine.'), input)
}

export const readHosts = async () => {
  await authorizeHosts()
  return withShownState(await client.listHosts())
}

/** How to start the agent of a host that serves what is asked for, without a token. */
export const readAgentCommand = async (services: AgentCommandQuery) => {
  await authorizeHosts()
  return client.getAgentCommand(services)
}

/** The console channel state of each host, from the libvirt diagnostics. A read that fails leaves the states out. */
export const readHostConsoleStates = async (): Promise<HostConsoleStates> => {
  await authorizeVirtualMachines('admin')
  try {
    const summary = await orchestratorDiagnosticsClient.healthSummary()
    const contribution: unknown = (summary.services as Record<string, unknown>).libvirt
    return Object.fromEntries(
      vmHostHealth(contribution).map(host => [host.hostId, { session: host.sshSession, failure: host.consoleFailure }])
    )
  } catch {
    return {}
  }
}

export const readHost = async (hostIdParam: string) => {
  const id = hostId(hostIdParam)
  const host = (await readHosts()).find(candidate => candidate.id === id)
  if (!host)
    throw new PublicActionError('Host not found.', {
      code: 'not_found',
      status: 404,
      messageKey: 'errors.virtualMachines.hostNotFound'
    })
  return host
}

export const readHostResources = async (hostIdParam: string, signal?: AbortSignal) => {
  await authorizeVirtualMachines('admin')
  return client.getHostResources(hostId(hostIdParam), signal)
}

export const readHostPublicKey = async (hostIdParam: string) => {
  await authorizeVirtualMachines('admin')
  return client.getHostPublicKey(hostId(hostIdParam))
}

export const readNetworks = async (hostIdParam: string) => {
  const { caller } = await authorizeVirtualMachines('admin')
  return client.listNetworks(caller, hostId(hostIdParam))
}

export const readNetworkXml = async (hostIdParam: string, uuidParam: string) => {
  const { caller } = await authorizeVirtualMachines('admin')
  return client.getNetworkXml(caller, hostId(hostIdParam), uuid(uuidParam, 'Invalid network.'))
}

/** A network's stored definition: XML, revision and structured settings. Administrators only. */
export const readNetworkConfig = async (hostIdParam: string, uuidParam: string) => {
  const { caller } = await authorizeVirtualMachines('admin')
  return client.getNetworkConfig(caller, hostId(hostIdParam), uuid(uuidParam, 'Invalid network.'))
}

/** The leases a network's DHCP server handed out. Administrators only. */
export const readNetworkDhcpLeases = async (hostIdParam: string, uuidParam: string) => {
  const { caller } = await authorizeVirtualMachines('admin')
  const { leases } = await client.listNetworkDhcpLeases(
    caller,
    hostId(hostIdParam),
    uuid(uuidParam, 'Invalid network.')
  )
  return leases
}

/**
 * The machines of a host with an interface on the named network, with the MAC addresses of those interfaces, from
 * the orchestrator's kept hardware: one read, not one per machine.
 */
export const readNetworkMachines = async (hostIdParam: string, networkName: string) => {
  const { caller } = await authorizeVirtualMachines('admin')
  const host = hostId(hostIdParam)
  const [{ machines }, hardware] = await Promise.all([
    client.listMachines(caller),
    client.listMachineHardware(caller, host)
  ])
  const attached = new Map(
    hardware.machines.flatMap(machine => {
      const macs = machine.interfaces
        .filter(nic => nic.attachment.kind === 'network' && nic.attachment.network === networkName)
        .map(nic => nic.mac.toLowerCase())
      return macs.length > 0 ? [[machine.uuid, macs] as const] : []
    })
  )
  return machines.flatMap(machine => {
    const macs = machine.hostId === host ? attached.get(machine.uuid) : undefined
    return macs ? [{ ...machine, macs }] : []
  })
}

/** The machines on a network, with the addresses that its DHCP server gave them, for the panel beside the list. */
export const readNetworkAddresses = async (
  hostIdParam: string,
  uuidParam: string
): Promise<VirtualMachineNetworkMachine[]> => {
  const wanted = uuid(uuidParam, 'Invalid network.').toLowerCase()
  const { networks } = await readNetworks(hostIdParam)
  const network = networks.find(candidate => candidate.uuid === wanted)
  if (!network) throw new PublicActionError('Network not found.', { code: 'not_found', status: 404 })
  const [machines, leases] = await Promise.all([
    readNetworkMachines(hostIdParam, network.name),
    // A stopped network hands out no addresses. Without the leases, the machines are still worth showing.
    network.state === 'active' ? readNetworkDhcpLeases(hostIdParam, wanted).catch(() => null) : []
  ])
  return machines.map(({ macs, hostId: host, uuid: machineUuid, name, displayName, state, stateReason }) => ({
    hostId: host,
    uuid: machineUuid,
    name,
    displayName,
    state,
    stateReason,
    interfaces: macs.map(mac => ({
      mac,
      addresses: leases && leases.filter(lease => lease.mac?.toLowerCase() === mac).map(lease => lease.ip)
    }))
  }))
}

export const readStoragePools = async (hostIdParam: string) => {
  const { caller } = await authorizeVirtualMachines('admin')
  return client.listStoragePools(caller, hostId(hostIdParam))
}

export const readVolumes = async (hostIdParam: string, poolUuidParam: string) => {
  const { caller } = await authorizeVirtualMachines('admin')
  return client.listVolumes(caller, hostId(hostIdParam), uuid(poolUuidParam, 'Invalid storage pool.'))
}

type PoolRef = { name: string; path: string | null }
type DiskSource = Awaited<ReturnType<typeof client.listMachineHardware>>['machines'][number]['disks'][number]['source']

/** The volume a disk source is: named in the pool, or a file under the pool's directory. */
const volumeOfSource = (source: DiskSource | null, pool: PoolRef): string | null => {
  if (source?.kind === 'volume') return source.pool === pool.name ? (source.volume ?? null) : null
  if (source?.kind !== 'file' || !pool.path) return null
  const prefix = `${pool.path.replace(/\/$/, '')}/`
  return source.path?.startsWith(prefix) ? source.path.slice(prefix.length) : null
}

/** The machines of a host that use volumes of a pool, by volume name, from the orchestrator's kept hardware. */
export const readVolumeUsers = async (hostIdParam: string, pool: PoolRef): Promise<Record<string, string[]>> => {
  const { caller } = await authorizeVirtualMachines('admin')
  const { machines } = await client.listMachineHardware(caller, hostId(hostIdParam))
  const users: Record<string, string[]> = {}
  for (const machine of machines) {
    for (const disk of machine.disks) {
      const volume = volumeOfSource(disk.source, pool)
      if (volume === null) continue
      const names = (users[volume] ??= [])
      if (!names.includes(machine.name)) names.push(machine.name)
    }
  }
  return users
}

export const readMachineHostDevices = async (hostIdParam: string, uuidParam: string) => {
  const { caller } = await authorizeVirtualMachines('admin')
  return client.getHostDevices(caller, hostId(hostIdParam), uuid(uuidParam, 'Invalid machine.'))
}

/** What a running machine gets at its next start. Only for accounts that may view backend details. */
export const readMachinePendingChanges = async (hostIdParam: string, uuidParam: string) => {
  const { caller } = await authorizeVirtualMachines('viewBackendDetails')
  return client.getPendingChanges(caller, hostId(hostIdParam), uuid(uuidParam, 'Invalid machine.'))
}

/** What the host supports for the machine and the hardware editor's device options. */
export const readMachineCompatibility = async (hostIdParam: string, uuidParam: string) => {
  const { caller } = await authorizeVirtualMachines('viewBackendDetails')
  return client.getCompatibility(caller, hostId(hostIdParam), uuid(uuidParam, 'Invalid machine.'))
}

export const readMachineHealth = async (hostIdParam: string, uuidParam: string) => {
  const { caller } = await authorizeVirtualMachines('viewBackendDetails')
  return client.getHealth(caller, hostId(hostIdParam), uuid(uuidParam, 'Invalid machine.'))
}

export const readMachineGuestInfo = async (hostIdParam: string, uuidParam: string) => {
  const { caller } = await authorizeVirtualMachines('viewBackendDetails')
  return client.getGuestInfo(caller, hostId(hostIdParam), uuid(uuidParam, 'Invalid machine.'))
}

export const readMachineSnapshots = async (hostIdParam: string, uuidParam: string) => {
  const { caller } = await authorizeVirtualMachines('manageSnapshots')
  return client.listSnapshots(caller, hostId(hostIdParam), uuid(uuidParam, 'Invalid machine.'))
}

/** Everything that can be tuned on the machine, live and stored. Administrators only. */
export const readMachineTuning = async (hostIdParam: string, uuidParam: string) => {
  const { caller } = await authorizeVirtualMachines('admin')
  return machineTuningStorageClient.getTuning(caller, hostId(hostIdParam), uuid(uuidParam, 'Invalid machine.'))
}

/** The machine's disks, block jobs, checkpoints and running job. Administrators only. */
export const readMachineStorage = async (hostIdParam: string, uuidParam: string) => {
  const { caller } = await authorizeVirtualMachines('admin')
  return machineTuningStorageClient.getStorage(caller, hostId(hostIdParam), uuid(uuidParam, 'Invalid machine.'))
}
