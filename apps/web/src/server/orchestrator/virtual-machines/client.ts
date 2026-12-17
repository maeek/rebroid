import 'server-only'
import { encodePathSegment } from '../path-segment'
import { emptyRequest, request } from '../request'
import { virtualMachineCallerHeaders, type VirtualMachineCaller } from './caller'
import {
  hostListSchema,
  hostPublicKeySchema,
  machineConsoleInfoSchema,
  machineDetailResponseSchema,
  machineListSchema,
  machineXmlSchema,
  networkListSchema,
  storagePoolListSchema,
  virtualMachineStreamTokenSchema,
  volumeListSchema
} from './schemas'

const machinePath = (hostId: string, uuid: string) =>
  `/virtual-machines/hosts/${encodePathSegment(hostId)}/machines/${encodePathSegment(uuid)}`
const hostPath = (hostId: string) => `/virtual-machines/hosts/${encodePathSegment(hostId)}`

const scoped = (caller: VirtualMachineCaller, signal?: AbortSignal) => ({
  headers: virtualMachineCallerHeaders(caller),
  signal
})

export const orchestratorVirtualMachinesClient = {
  listMachines(caller: VirtualMachineCaller, signal?: AbortSignal) {
    return emptyRequest('/virtual-machines/machines', machineListSchema, scoped(caller, signal))
  },

  getMachine(caller: VirtualMachineCaller, hostId: string, uuid: string) {
    return emptyRequest(machinePath(hostId, uuid), machineDetailResponseSchema, scoped(caller))
  },

  getConsoleInfo(caller: VirtualMachineCaller, hostId: string, uuid: string) {
    return emptyRequest(`${machinePath(hostId, uuid)}/console`, machineConsoleInfoSchema, scoped(caller))
  },

  getMachineXml(caller: VirtualMachineCaller, hostId: string, uuid: string) {
    return emptyRequest(`${machinePath(hostId, uuid)}/xml`, machineXmlSchema, scoped(caller))
  },

  /** A single-use token for the live stream, valid for the caller's scope. */
  createEventStreamToken(caller: VirtualMachineCaller, signal?: AbortSignal) {
    return request(
      '/virtual-machines/events/token',
      { method: 'POST', ...scoped(caller, signal) },
      virtualMachineStreamTokenSchema
    )
  },

  /** Host routes do not read the caller: the web app limits them to administrators. */
  listHosts() {
    return emptyRequest('/virtual-machines/hosts', hostListSchema)
  },

  /** `from` is the comma-separated address list of the suggested `authorized_keys` line. */
  getHostPublicKey(hostId: string, from?: string) {
    const query = from ? `?${new URLSearchParams({ from })}` : ''
    return emptyRequest(`${hostPath(hostId)}/public-key${query}`, hostPublicKeySchema)
  },

  listNetworks(caller: VirtualMachineCaller, hostId: string) {
    return emptyRequest(`${hostPath(hostId)}/networks`, networkListSchema, scoped(caller))
  },

  listStoragePools(caller: VirtualMachineCaller, hostId: string) {
    return emptyRequest(`${hostPath(hostId)}/storage-pools`, storagePoolListSchema, scoped(caller))
  },

  listVolumes(caller: VirtualMachineCaller, hostId: string, poolUuid: string) {
    return emptyRequest(
      `${hostPath(hostId)}/storage-pools/${encodePathSegment(poolUuid)}/volumes`,
      volumeListSchema,
      scoped(caller)
    )
  }
}
