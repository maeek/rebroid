import 'server-only'
import { z } from 'zod'
import { PublicActionError } from '@/server/errors/public-action-error'
import { parseRouteInput, routeResourceId } from '@/server/http/route-input'
import { orchestratorDiagnosticsClient } from '@/server/orchestrator/diagnostics/client'
import { vmHostHealth } from '@/shared/model/virtual-machines/vm-host-health'
import { authorizeVirtualMachines } from './caller'
import { orchestratorVirtualMachinesClient as client } from './client'
import type { HostConsoleStates } from '@/shared/contracts/virtual-machine-host-console'
import type { VirtualMachineDetailRead } from '@/shared/contracts/virtual-machines'

const hostIdSchema = routeResourceId
const uuidSchema = z.uuid()
const publicKeyFromSchema = z.string().trim().max(2000).optional()

const hostId = (value: string) => parseRouteInput(hostIdSchema, value, 'Invalid host.')
const uuid = (value: string, message: string) => parseRouteInput(uuidSchema, value, message)

export const readMachines = async () => {
  const { caller } = await authorizeVirtualMachines('view')
  return client.listMachines(caller)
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

export const readMachineXml = async (hostIdParam: string, uuidParam: string) => {
  const { caller } = await authorizeVirtualMachines('viewBackendDetails')
  return client.getMachineXml(caller, hostId(hostIdParam), uuid(uuidParam, 'Invalid machine.'))
}

/** One sample of a machine's cumulative counters. The orchestrator limits the read to machines the caller may see. */
export const readMachineStats = async (hostIdParam: string, uuidParam: string) => {
  const { caller } = await authorizeVirtualMachines('view')
  return client.getMachineStats(caller, hostId(hostIdParam), uuid(uuidParam, 'Invalid machine.'))
}

/** The stored definition for the hardware editor. Only for accounts that may view backend details. */
export const readMachineDefinition = async (hostIdParam: string, uuidParam: string) => {
  const { caller } = await authorizeVirtualMachines('viewBackendDetails')
  return client.getDefinition(caller, hostId(hostIdParam), uuid(uuidParam, 'Invalid machine.'))
}

export const readHosts = async () => {
  await authorizeVirtualMachines('admin')
  return client.listHosts()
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
  await authorizeVirtualMachines('admin')
  const id = hostId(hostIdParam)
  const host = (await client.listHosts()).find(candidate => candidate.id === id)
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

export const readHostPublicKey = async (hostIdParam: string, from: string | null) => {
  await authorizeVirtualMachines('admin')
  const addresses = parseRouteInput(publicKeyFromSchema, from ?? undefined, 'Invalid address list.')
  return client.getHostPublicKey(hostId(hostIdParam), addresses)
}

export const readNetworks = async (hostIdParam: string) => {
  const { caller } = await authorizeVirtualMachines('admin')
  return client.listNetworks(caller, hostId(hostIdParam))
}

export const readNetworkXml = async (hostIdParam: string, uuidParam: string) => {
  const { caller } = await authorizeVirtualMachines('admin')
  return client.getNetworkXml(caller, hostId(hostIdParam), uuid(uuidParam, 'Invalid network.'))
}

const attachmentReadConcurrency = 6

/**
 * The machines of a host with an interface on the named network. libvirt lists a machine's interfaces only in its
 * detail, so this reads each machine of the host; one that cannot be read is left out.
 */
export const readNetworkMachines = async (hostIdParam: string, networkName: string) => {
  const { caller } = await authorizeVirtualMachines('admin')
  const host = hostId(hostIdParam)
  const { machines } = await client.listMachines(caller)
  const onHost = machines.filter(machine => machine.hostId === host)
  const attached: typeof onHost = []
  for (let start = 0; start < onHost.length; start += attachmentReadConcurrency) {
    const batch = onHost.slice(start, start + attachmentReadConcurrency)
    const details = await Promise.all(
      batch.map(machine => client.getMachine(caller, host, machine.uuid).catch(() => null))
    )
    batch.forEach((machine, index) => {
      const interfaces = details[index]?.machine.interfaces ?? []
      if (interfaces.some(nic => nic.attachment.kind === 'network' && nic.attachment.network === networkName))
        attached.push(machine)
    })
  }
  return attached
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
type DiskSource = Awaited<ReturnType<typeof client.getMachine>>['machine']['disks'][number]['source']

/** The volume a disk source is: named in the pool, or a file under the pool's directory. */
const volumeOfSource = (source: DiskSource | null, pool: PoolRef): string | null => {
  if (source?.kind === 'volume') return source.pool === pool.name ? (source.volume ?? null) : null
  if (source?.kind !== 'file' || !pool.path) return null
  const prefix = `${pool.path.replace(/\/$/, '')}/`
  return source.path?.startsWith(prefix) ? source.path.slice(prefix.length) : null
}

/**
 * The machines of a host that use volumes of a pool, by volume name. Machines that cannot be read are left out.
 */
export const readVolumeUsers = async (hostIdParam: string, pool: PoolRef): Promise<Record<string, string[]>> => {
  const { caller } = await authorizeVirtualMachines('admin')
  const host = hostId(hostIdParam)
  const { machines } = await client.listMachines(caller)
  const details = await Promise.all(
    machines
      .filter(machine => machine.hostId === host)
      .map(machine => client.getMachine(caller, host, machine.uuid).catch(() => null))
  )
  const users: Record<string, string[]> = {}
  for (const detail of details) {
    if (!detail) continue
    for (const disk of detail.machine.disks) {
      const volume = volumeOfSource(disk.source, pool)
      if (volume === null) continue
      const names = (users[volume] ??= [])
      if (!names.includes(detail.machine.name)) names.push(detail.machine.name)
    }
  }
  return users
}

export const readMachineHostDevices = async (hostIdParam: string, uuidParam: string) => {
  const { caller } = await authorizeVirtualMachines('admin')
  return client.getHostDevices(caller, hostId(hostIdParam), uuid(uuidParam, 'Invalid machine.'))
}

export const readMachineDeviceOptions = async (hostIdParam: string, uuidParam: string) => {
  const { caller } = await authorizeVirtualMachines('viewBackendDetails')
  return client.getDeviceOptions(caller, hostId(hostIdParam), uuid(uuidParam, 'Invalid machine.'))
}
