import 'server-only'
import { z } from 'zod'
import { PublicActionError } from '@/server/errors/public-action-error'
import { parseRouteInput, routeResourceId } from '@/server/http/route-input'
import { authorizeVirtualMachines } from './caller'
import { orchestratorVirtualMachinesClient as client } from './client'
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

export const readHosts = async () => {
  await authorizeVirtualMachines('admin', { ignoreFeature: true })
  return client.listHosts()
}

export const readHost = async (hostIdParam: string) => {
  await authorizeVirtualMachines('admin', { ignoreFeature: true })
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

export const readHostPublicKey = async (hostIdParam: string, from: string | null) => {
  await authorizeVirtualMachines('admin', { ignoreFeature: true })
  const addresses = parseRouteInput(publicKeyFromSchema, from ?? undefined, 'Invalid address list.')
  return client.getHostPublicKey(hostId(hostIdParam), addresses)
}

export const readNetworks = async (hostIdParam: string) => {
  const { caller } = await authorizeVirtualMachines('admin')
  return client.listNetworks(caller, hostId(hostIdParam))
}

export const readStoragePools = async (hostIdParam: string) => {
  const { caller } = await authorizeVirtualMachines('admin')
  return client.listStoragePools(caller, hostId(hostIdParam))
}

export const readVolumes = async (hostIdParam: string, poolUuidParam: string) => {
  const { caller } = await authorizeVirtualMachines('admin')
  return client.listVolumes(caller, hostId(hostIdParam), uuid(poolUuidParam, 'Invalid storage pool.'))
}
