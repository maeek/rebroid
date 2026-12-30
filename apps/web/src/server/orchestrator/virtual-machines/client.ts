import { screenPreviewSchema } from '@rebroid/core/contracts/shared-answers'
import { runtimeQuotaHeaderValues } from '@rebroid/core/machines/runtime-quota'
import {
  consoleSessionSchema,
  consoleSettingsSchema,
  consoleSetupResponseSchema,
  machineConsoleInfoSchema
} from '@rebroid/core/virtual-machines/console'
import {
  machineDefinitionPreviewSchema,
  machineDefinitionSchema,
  machineDefinitionUpdateResponseSchema,
  machineHostDeviceListSchema
} from '@rebroid/core/virtual-machines/definition'
import { type DownloadGuestTools, guestToolsDownloadSchema } from '@rebroid/core/virtual-machines/guest-tools'
import {
  createdHostSchema,
  hostAgentCommandSchema,
  hostEnrolmentSchema,
  hostListSchema,
  hostPublicKeySchema,
  hostResourcesSchema,
  hostSchema
} from '@rebroid/core/virtual-machines/hosts'
import {
  machineActionResponseSchema,
  machineDetailResponseSchema,
  machineHardwareListSchema,
  machineListSchema,
  machineSnapshotListSchema,
  machineSnapshotSchema,
  machineXmlResponseSchema
} from '@rebroid/core/virtual-machines/machines'
import { machineAnnotationSchema } from '@rebroid/core/virtual-machines/metadata'
import {
  createNetworkResponseSchema,
  networkActionResponseSchema,
  networkConfigSchema,
  networkConfigUpdateResponseSchema,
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
import {
  storagePoolActionResponseSchema,
  storagePoolListSchema,
  volumeListSchema
} from '@rebroid/core/virtual-machines/storage'
import 'server-only'
import { groupDefinitionErrors } from '@/shared/model/virtual-machines/machine-definition-errors'
import { encodePathSegment } from '../path-segment'
import { emptyRequest, jsonRequest, jsonRequestVoid, request, requestVoid } from '../request'
import { scoped, virtualMachineCallerHeaders, type VirtualMachineCaller } from './caller'
import { hostPath, machinePath } from './paths'
import { byField, refusedAsFieldErrors } from './refused-changes'
import type {
  VirtualMachinePulsesRequest,
  CreateStoragePoolInput,
  CreateVirtualMachineHostInput,
  UpdateVirtualMachineHostInput,
  VirtualMachineConsoleSessionMint,
  VirtualMachineDefinitionChange,
  VirtualMachineKeyboardLayout,
  VirtualMachineLifecycleAction,
  VirtualMachineMetadataInput,
  VirtualMachineStoragePoolAction,
  VirtualMachineNetworkAction,
  VirtualMachineNetworkConfigChange,
  VirtualMachineSnapshotInput,
  CreateVirtualMachineNetworkInput
} from '@/shared/contracts/virtual-machines'

const poolPath = (hostId: string, poolUuid: string) =>
  `${hostPath(hostId)}/storage-pools/${encodePathSegment(poolUuid)}`
const networkPath = (hostId: string, uuid: string) => `${hostPath(hostId)}/networks/${encodePathSegment(uuid)}`

/** A delete may take 30 s, wait as long for another one of the same pool, and then read the pool again. */
const volumeDeleteTimeoutMs = 75_000

/** The orchestrator waits 20 s for the server behind a link. */
const downloadAnswerTimeoutMs = 30_000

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

  /** Takes a snapshot; for administrators. A name the machine already uses is a 409 `snapshot_exists`. */
  createSnapshot(caller: VirtualMachineCaller, hostId: string, uuid: string, input: VirtualMachineSnapshotInput) {
    return jsonRequest(`${machinePath(hostId, uuid)}/snapshots`, 'POST', input, machineSnapshotSchema, scoped(caller))
  },

  /**
   * Returns the machine to a snapshot and answers with the machine read again. A revert that brings a stopped machine
   * back running counts against the open-machine limit.
   */
  revertSnapshot(
    caller: VirtualMachineCaller,
    hostId: string,
    uuid: string,
    name: string,
    maxOpenMachines: number | null
  ) {
    return request(
      `${machinePath(hostId, uuid)}/snapshots/${encodePathSegment(name)}/revert`,
      {
        method: 'POST',
        headers: {
          ...virtualMachineCallerHeaders(caller),
          ...runtimeQuotaHeaderValues({ maxOpenApps: maxOpenMachines })
        }
      },
      machineActionResponseSchema
    )
  },

  deleteSnapshot(caller: VirtualMachineCaller, hostId: string, uuid: string, name: string) {
    return requestVoid(`${machinePath(hostId, uuid)}/snapshots/${encodePathSegment(name)}`, {
      method: 'DELETE',
      ...scoped(caller)
    })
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

  /**
   * Applies a definition change in one redefinition. A stale revision is a 409. The refused parts of an invalid
   * change come back as a 422 `PublicActionError` whose `fieldErrors` are keyed by `definitionErrorKey`.
   */
  updateDefinition(caller: VirtualMachineCaller, hostId: string, uuid: string, change: VirtualMachineDefinitionChange) {
    return refusedAsFieldErrors(
      () =>
        jsonRequest(
          `${machinePath(hostId, uuid)}/definition`,
          'PATCH',
          change,
          machineDefinitionUpdateResponseSchema,
          scoped(caller)
        ),
      'Some of the hardware changes were refused.',
      groupDefinitionErrors
    )
  },

  /** Drops the changes a running machine waits for: the configuration it runs with is stored again. */
  discardPendingDefinition(caller: VirtualMachineCaller, hostId: string, uuid: string, expectedRevision: string) {
    return refusedAsFieldErrors(
      () =>
        jsonRequest(
          `${machinePath(hostId, uuid)}/definition/pending/discard`,
          'POST',
          { expectedRevision },
          machineDefinitionUpdateResponseSchema,
          scoped(caller)
        ),
      'The waiting changes could not be dropped.',
      groupDefinitionErrors
    )
  },

  /** Host routes do not read the caller: the web app limits them to administrators. */
  listHosts() {
    return emptyRequest('/virtual-machines/hosts', hostListSchema)
  },

  /** How to start an agent that serves what is asked for, without a token. */
  getAgentCommand({ virtualMachines, docker }: { virtualMachines: boolean; docker: boolean }) {
    return emptyRequest(
      `/virtual-machines/hosts/agent-command?virtualMachines=${virtualMachines}&docker=${docker}`,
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

  createHost(input: CreateVirtualMachineHostInput) {
    return jsonRequest('/virtual-machines/hosts', 'POST', input, createdHostSchema)
  },

  updateHost(hostId: string, input: UpdateVirtualMachineHostInput) {
    return jsonRequest(hostPath(hostId), 'PATCH', input, hostSchema)
  },

  /** Pins the key the host presents now. `fingerprint` is the one the admin confirmed. */
  acceptHostKey(hostId: string, fingerprint: string) {
    return jsonRequestVoid(`${hostPath(hostId)}/accept-host-key`, 'POST', { fingerprint })
  },

  /** Generates a new key pair. The old key stays in use until a connection with the new one succeeds. */
  rekeyHost(hostId: string) {
    return request(`${hostPath(hostId)}/rekey`, { method: 'POST' }, hostPublicKeySchema)
  },

  /** Connects now instead of after the retry wait; answers with the host once that attempt ended. */
  reconnectHost(hostId: string) {
    return request(`${hostPath(hostId)}/reconnect`, { method: 'POST' }, hostSchema)
  },

  /** A new command for the host's agent. The current agent, or SSH, works until the new agent connects. */
  enrolHost(hostId: string, address: string, docker: boolean) {
    return jsonRequest(`${hostPath(hostId)}/enrolment`, 'POST', { address, docker }, hostEnrolmentSchema)
  },

  removeHost(hostId: string) {
    return requestVoid(hostPath(hostId), { method: 'DELETE' })
  },

  /** Every machine of a host with its disks and interfaces, as the orchestrator keeps them. For administrators. */
  listMachineHardware(caller: VirtualMachineCaller, hostId: string) {
    return emptyRequest(`${hostPath(hostId)}/machine-hardware`, machineHardwareListSchema, scoped(caller))
  },

  listNetworks(caller: VirtualMachineCaller, hostId: string) {
    return emptyRequest(`${hostPath(hostId)}/networks`, networkListSchema, scoped(caller))
  },

  /** Defines a NAT or isolated network and optionally starts it. A taken name is a 409. */
  createNetwork(caller: VirtualMachineCaller, hostId: string, input: CreateVirtualMachineNetworkInput) {
    return jsonRequest(`${hostPath(hostId)}/networks`, 'POST', input, createNetworkResponseSchema, scoped(caller))
  },

  /** Removes a stopped network's definition. An active network is a 409. */
  removeNetwork(caller: VirtualMachineCaller, hostId: string, uuid: string) {
    return requestVoid(networkPath(hostId, uuid), { method: 'DELETE', ...scoped(caller) })
  },

  getNetworkXml(caller: VirtualMachineCaller, hostId: string, uuid: string) {
    return emptyRequest(`${networkPath(hostId, uuid)}/xml`, networkXmlResponseSchema, scoped(caller))
  },

  /** The stored definition with its revision and structured settings. */
  getNetworkConfig(caller: VirtualMachineCaller, hostId: string, uuid: string) {
    return emptyRequest(`${networkPath(hostId, uuid)}/config`, networkConfigSchema, scoped(caller))
  },

  /** Stores new settings or XML. A stale revision is a 409, refused fields a 422 with `errors`. */
  updateNetworkConfig(
    caller: VirtualMachineCaller,
    hostId: string,
    uuid: string,
    change: VirtualMachineNetworkConfigChange
  ) {
    return refusedAsFieldErrors(
      () =>
        jsonRequest(
          `${networkPath(hostId, uuid)}/config`,
          'PUT',
          change,
          networkConfigUpdateResponseSchema,
          scoped(caller)
        ),
      'Some of the network settings were refused.',
      byField('settings')
    )
  },

  listNetworkDhcpLeases(caller: VirtualMachineCaller, hostId: string, uuid: string) {
    return emptyRequest(`${networkPath(hostId, uuid)}/dhcp-leases`, networkDhcpLeaseListSchema, scoped(caller))
  },

  runNetworkAction(caller: VirtualMachineCaller, hostId: string, uuid: string, action: VirtualMachineNetworkAction) {
    return emptyRequest(`${networkPath(hostId, uuid)}/actions/${action}`, networkActionResponseSchema, {
      method: 'POST',
      ...scoped(caller)
    })
  },

  setNetworkAutostart(caller: VirtualMachineCaller, hostId: string, uuid: string, enabled: boolean) {
    return jsonRequest(
      `${networkPath(hostId, uuid)}/autostart`,
      'PUT',
      { enabled },
      networkActionResponseSchema,
      scoped(caller)
    )
  },

  listStoragePools(caller: VirtualMachineCaller, hostId: string) {
    return emptyRequest(`${hostPath(hostId)}/storage-pools`, storagePoolListSchema, scoped(caller))
  },

  /** Defines a directory pool on the host; answers with the pool read again. A name already in use is a 409. */
  createPool(caller: VirtualMachineCaller, hostId: string, input: CreateStoragePoolInput) {
    return jsonRequest(
      `${hostPath(hostId)}/storage-pools`,
      'POST',
      input,
      storagePoolActionResponseSchema,
      scoped(caller)
    )
  },

  /** Activates or deactivates a pool; answers with the pool read again. A pool in the wrong state is a 409. */
  runPoolAction(
    caller: VirtualMachineCaller,
    hostId: string,
    poolUuid: string,
    action: VirtualMachineStoragePoolAction
  ) {
    return emptyRequest(`${poolPath(hostId, poolUuid)}/actions/${action}`, storagePoolActionResponseSchema, {
      method: 'POST',
      ...scoped(caller)
    })
  },

  setPoolAutostart(caller: VirtualMachineCaller, hostId: string, poolUuid: string, enabled: boolean) {
    return jsonRequest(
      `${poolPath(hostId, poolUuid)}/autostart`,
      'PUT',
      { enabled },
      storagePoolActionResponseSchema,
      scoped(caller)
    )
  },

  /** Removes an inactive pool's definition; the data of its volumes stays on the host. */
  removePool(caller: VirtualMachineCaller, hostId: string, poolUuid: string) {
    return requestVoid(poolPath(hostId, poolUuid), {
      method: 'DELETE',
      ...scoped(caller)
    })
  },

  /** Deletes a volume and its data from the host. The pool must be active (409 otherwise). */
  removeVolume(caller: VirtualMachineCaller, hostId: string, poolUuid: string, volumeName: string) {
    return requestVoid(`${poolPath(hostId, poolUuid)}/volumes/${encodePathSegment(volumeName)}`, {
      method: 'DELETE',
      timeoutMs: volumeDeleteTimeoutMs,
      ...scoped(caller)
    })
  },

  createVolume(caller: VirtualMachineCaller, hostId: string, poolUuid: string, name: string, sizeGiB: number) {
    return jsonRequestVoid(`${poolPath(hostId, poolUuid)}/volumes`, 'POST', { name, sizeGiB }, scoped(caller))
  },

  /** Lets whoever can see a machine of the host insert the disc, or takes that back. */
  approveGuestTools(
    caller: VirtualMachineCaller,
    hostId: string,
    poolUuid: string,
    volumeName: string,
    approved: boolean
  ) {
    return jsonRequestVoid(
      `${poolPath(hostId, poolUuid)}/volumes/${encodePathSegment(volumeName)}/guest-tools`,
      'PUT',
      { approved },
      scoped(caller)
    )
  },

  /** Answers once the server behind the link has said what it sends; a job goes on with it. */
  downloadGuestTools(caller: VirtualMachineCaller, hostId: string, poolUuid: string, input: DownloadGuestTools) {
    return jsonRequest(`${poolPath(hostId, poolUuid)}/guest-tools/download`, 'POST', input, guestToolsDownloadSchema, {
      timeoutMs: downloadAnswerTimeoutMs,
      ...scoped(caller)
    })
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
      headers: {
        ...virtualMachineCallerHeaders(caller),
        ...(counted && runtimeQuotaHeaderValues({ maxOpenApps: maxOpenMachines }))
      }
    })
  },

  setAutostart(caller: VirtualMachineCaller, hostId: string, uuid: string, enabled: boolean) {
    return jsonRequest(
      `${machinePath(hostId, uuid)}/autostart`,
      'PUT',
      { enabled },
      machineActionResponseSchema,
      scoped(caller)
    )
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
  },

  setUpConsole(caller: VirtualMachineCaller, hostId: string, uuid: string) {
    return emptyRequest(`${machinePath(hostId, uuid)}/console/setup`, consoleSetupResponseSchema, {
      method: 'POST',
      ...scoped(caller)
    })
  },

  takeConsoleClipboard(caller: VirtualMachineCaller, hostId: string, uuid: string) {
    return emptyRequest(`${machinePath(hostId, uuid)}/console/clipboard`, consoleSetupResponseSchema, {
      method: 'POST',
      ...scoped(caller)
    })
  },

  setKeyboardLayout(
    caller: VirtualMachineCaller,
    hostId: string,
    uuid: string,
    keyboardLayout: VirtualMachineKeyboardLayout
  ) {
    return jsonRequest(
      `${machinePath(hostId, uuid)}/console/settings`,
      'PUT',
      { keyboardLayout },
      consoleSettingsSchema,
      scoped(caller)
    )
  }
}
