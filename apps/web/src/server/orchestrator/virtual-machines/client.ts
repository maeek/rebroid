import { machineMetricsSchema } from '@rebroid/core/contracts/metrics'
import { screenPreviewSchema } from '@rebroid/core/contracts/shared-answers'
import { consoleSessionSchema, machineConsoleInfoSchema } from '@rebroid/core/virtual-machines/console'
import {
  machineDefinitionPreviewSchema,
  machineDefinitionSchema,
  machineHostDeviceListSchema
} from '@rebroid/core/virtual-machines/definition'
import {
  hostAgentCommandSchema,
  hostListSchema,
  hostPublicKeySchema,
  hostResourcesSchema
} from '@rebroid/core/virtual-machines/hosts'
import {
  machineActionResponseSchema,
  machineDetailResponseSchema,
  machineHardwareListSchema,
  machineListSchema,
  machineSnapshotListSchema,
  machineXmlResponseSchema
} from '@rebroid/core/virtual-machines/machines'
import { machineAnnotationSchema } from '@rebroid/core/virtual-machines/metadata'
import {
  networkConfigSchema,
  networkDhcpLeaseListSchema,
  networkListSchema,
  networkXmlResponseSchema
} from '@rebroid/core/virtual-machines/networks'
import {
  machineCompatibilitySchema,
  machineGuestInfoSchema,
  machineHealthSchema,
  machinePendingChangesSchema,
  machineStatsResponseSchema,
  pulsesResponseSchema
} from '@rebroid/core/virtual-machines/stats'
import { storagePoolListSchema, volumeListSchema } from '@rebroid/core/virtual-machines/storage'
import 'server-only'
import { encodePathSegment } from '../path-segment'
import { emptyRequest, jsonRequest } from '../request'
import { scoped, scopedToLimit, type VirtualMachineCaller } from './caller'
import { hostPath, machinePath } from './paths'
import type { MetricRange } from '@/shared/contracts/metrics'
import type {
  VirtualMachinePulsesRequest,
  VirtualMachineConsoleSessionMint,
  VirtualMachineDefinitionChange,
  VirtualMachineLifecycleAction,
  VirtualMachineMetadataInput
} from '@/shared/contracts/virtual-machines'
import type { AgentCommandQuery } from '@rebroid/core/virtual-machines/hosts'

const networkPath = (hostId: string, uuid: string) => `${hostPath(hostId)}/networks/${encodePathSegment(uuid)}`

/** Reads, and the changes that more than one place asks for. The others are in the actions. */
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

  /** A small picture of the machine's screen. A host that is busy or away can take its time. */
  getScreenshot(caller: VirtualMachineCaller, hostId: string, uuid: string, signal?: AbortSignal) {
    return emptyRequest(`${machinePath(hostId, uuid)}/console/screenshot`, screenPreviewSchema, scoped(caller, signal))
  },

  getMachineXml(caller: VirtualMachineCaller, hostId: string, uuid: string) {
    return emptyRequest(`${machinePath(hostId, uuid)}/xml`, machineXmlResponseSchema, scoped(caller))
  },

  /** Recent CPU and memory of machines and hosts; the orchestrator leaves out what the caller may not see. */
  getPulses(caller: VirtualMachineCaller, input: VirtualMachinePulsesRequest) {
    return jsonRequest('/virtual-machines/pulses', 'POST', input, pulsesResponseSchema, scoped(caller))
  },

  getMachineStats(caller: VirtualMachineCaller, hostId: string, uuid: string) {
    return emptyRequest(`${machinePath(hostId, uuid)}/stats`, machineStatsResponseSchema, scoped(caller))
  },

  /** What a machine used before. */
  getMachineMetrics(
    caller: VirtualMachineCaller,
    hostId: string,
    uuid: string,
    range: MetricRange,
    signal?: AbortSignal
  ) {
    return emptyRequest(
      `${machinePath(hostId, uuid)}/metrics?range=${range}`,
      machineMetricsSchema,
      scoped(caller, signal)
    )
  },

  /** What a running machine gets at its next start. */
  getPendingChanges(caller: VirtualMachineCaller, hostId: string, uuid: string) {
    return emptyRequest(`${machinePath(hostId, uuid)}/definition/pending`, machinePendingChangesSchema, scoped(caller))
  },

  /** What the host supports for the machine, including the device options the hardware editor offers. */
  getCompatibility(caller: VirtualMachineCaller, hostId: string, uuid: string) {
    return emptyRequest(
      `${machinePath(hostId, uuid)}/definition/compatibility`,
      machineCompatibilitySchema,
      scoped(caller)
    )
  },

  getHealth(caller: VirtualMachineCaller, hostId: string, uuid: string) {
    return emptyRequest(`${machinePath(hostId, uuid)}/health`, machineHealthSchema, scoped(caller))
  },

  /** Asks the guest agent, so it is slower than other reads. */
  getGuestInfo(caller: VirtualMachineCaller, hostId: string, uuid: string) {
    return emptyRequest(`${machinePath(hostId, uuid)}/guest`, machineGuestInfoSchema, scoped(caller))
  },

  getHostDevices(caller: VirtualMachineCaller, hostId: string, uuid: string) {
    return emptyRequest(
      `${machinePath(hostId, uuid)}/definition/host-devices`,
      machineHostDeviceListSchema,
      scoped(caller)
    )
  },

  /** The machine's snapshots, newest first. */
  listSnapshots(caller: VirtualMachineCaller, hostId: string, uuid: string) {
    return emptyRequest(`${machinePath(hostId, uuid)}/snapshots`, machineSnapshotListSchema, scoped(caller))
  },

  /** The stored definition for the hardware editor: resources, devices and the revision a change must send back. */
  getDefinition(caller: VirtualMachineCaller, hostId: string, uuid: string) {
    return emptyRequest(`${machinePath(hostId, uuid)}/definition`, machineDefinitionSchema, scoped(caller))
  },

  /** What a definition change would do, without applying it. */
  previewDefinition(
    caller: VirtualMachineCaller,
    hostId: string,
    uuid: string,
    change: VirtualMachineDefinitionChange
  ) {
    return jsonRequest(
      `${machinePath(hostId, uuid)}/definition/preview`,
      'POST',
      change,
      machineDefinitionPreviewSchema,
      scoped(caller)
    )
  },

  /** Host routes do not read the caller: the web app limits them to administrators. */
  listHosts() {
    return emptyRequest('/virtual-machines/hosts', hostListSchema)
  },

  /** How to start an agent that serves what is asked for, without a token. */
  getAgentCommand({ virtualMachines, docker, containerWorkspaces }: AgentCommandQuery) {
    return emptyRequest(
      `/virtual-machines/hosts/agent-command?virtualMachines=${virtualMachines}&docker=${docker}&containerWorkspaces=${containerWorkspaces}`,
      hostAgentCommandSchema
    )
  },

  /** The host's live CPU and memory. CPU times are cumulative counters. */
  getHostResources(hostId: string, signal?: AbortSignal) {
    return emptyRequest(`${hostPath(hostId)}/resources`, hostResourcesSchema, { signal })
  },

  getHostPublicKey(hostId: string) {
    return emptyRequest(`${hostPath(hostId)}/public-key`, hostPublicKeySchema)
  },

  /** Every machine of a host with its disks and interfaces, as the orchestrator keeps them. For administrators. */
  listMachineHardware(caller: VirtualMachineCaller, hostId: string) {
    return emptyRequest(`${hostPath(hostId)}/machine-hardware`, machineHardwareListSchema, scoped(caller))
  },

  listNetworks(caller: VirtualMachineCaller, hostId: string) {
    return emptyRequest(`${hostPath(hostId)}/networks`, networkListSchema, scoped(caller))
  },

  getNetworkXml(caller: VirtualMachineCaller, hostId: string, uuid: string) {
    return emptyRequest(`${networkPath(hostId, uuid)}/xml`, networkXmlResponseSchema, scoped(caller))
  },

  /** The stored definition with its revision and structured settings. */
  getNetworkConfig(caller: VirtualMachineCaller, hostId: string, uuid: string) {
    return emptyRequest(`${networkPath(hostId, uuid)}/config`, networkConfigSchema, scoped(caller))
  },

  listNetworkDhcpLeases(caller: VirtualMachineCaller, hostId: string, uuid: string) {
    return emptyRequest(`${networkPath(hostId, uuid)}/dhcp-leases`, networkDhcpLeaseListSchema, scoped(caller))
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
  },

  /** Starts and resumes carry the account's open-machine limit; the orchestrator refuses a start past it. */
  runAction(
    caller: VirtualMachineCaller,
    hostId: string,
    uuid: string,
    action: VirtualMachineLifecycleAction,
    maxOpenMachines: number | null
  ) {
    const counted = action === 'start' || action === 'resume'
    return emptyRequest(`${machinePath(hostId, uuid)}/actions/${action}`, machineActionResponseSchema, {
      method: 'POST',
      ...(counted ? scopedToLimit(caller, maxOpenMachines) : scoped(caller))
    })
  },

  updateMetadata(caller: VirtualMachineCaller, hostId: string, uuid: string, input: VirtualMachineMetadataInput) {
    return jsonRequest(`${machinePath(hostId, uuid)}/metadata`, 'PUT', input, machineAnnotationSchema, scoped(caller))
  },

  /** Assigns, transfers or clears a machine's owner. The orchestrator accepts it only for scope `all`. */
  setOwner(caller: VirtualMachineCaller, hostId: string, uuid: string, ownerUserId: string | null) {
    return jsonRequest(
      `${machinePath(hostId, uuid)}/owner`,
      'PUT',
      { ownerUserId },
      machineAnnotationSchema,
      scoped(caller)
    )
  },

  /** A single-use console session for a running machine, valid for 60 seconds. */
  createConsoleSession(
    caller: VirtualMachineCaller,
    hostId: string,
    uuid: string,
    capabilities: VirtualMachineConsoleSessionMint['capabilities']
  ) {
    return jsonRequest(
      `${machinePath(hostId, uuid)}/console/sessions`,
      'POST',
      { capabilities },
      consoleSessionSchema,
      scoped(caller)
    )
  }
}
