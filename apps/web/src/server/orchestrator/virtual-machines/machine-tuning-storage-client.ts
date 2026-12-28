import {
  blockJobResponseSchema,
  filesystemCountSchema,
  machineCheckpointSchema,
  machineStorageSchema
} from '@rebroid/core/virtual-machines/storage'
import { machineTuningSchema, machineTuningUpdateResponseSchema } from '@rebroid/core/virtual-machines/tuning'
import 'server-only'
import { encodePathSegment } from '../path-segment'
import { emptyRequest, jsonRequest, jsonRequestVoid, requestVoid } from '../request'
import { scoped, type VirtualMachineCaller } from './caller'
import { machinePath } from './paths'
import { byField, refusedAsFieldErrors } from './refused-changes'
import type {
  VirtualMachineBackupRequest,
  VirtualMachineBlockJobRequest,
  VirtualMachineCheckpointRequest,
  VirtualMachineTuningChange
} from '@/shared/contracts/virtual-machines'

const storagePath = (hostId: string, uuid: string) => `${machinePath(hostId, uuid)}/storage`
const diskPath = (hostId: string, uuid: string, target: string) =>
  `${storagePath(hostId, uuid)}/disks/${encodePathSegment(target)}`

/** A machine's tuning and storage, through the orchestrator. Every call is for administrators. */
export const machineTuningStorageClient = {
  getTuning(caller: VirtualMachineCaller, hostId: string, uuid: string, signal?: AbortSignal) {
    return emptyRequest(`${machinePath(hostId, uuid)}/tuning`, machineTuningSchema, scoped(caller, signal))
  },

  /**
   * Applies tuning changes one libvirt call at a time. A refused part comes back as a 422 `PublicActionError` whose
   * `fieldErrors` are keyed by the part's path in the change, such as `vcpuPins.0.cpus`.
   */
  updateTuning(caller: VirtualMachineCaller, hostId: string, uuid: string, change: VirtualMachineTuningChange) {
    return refusedAsFieldErrors(
      () =>
        jsonRequest(
          `${machinePath(hostId, uuid)}/tuning`,
          'PATCH',
          change,
          machineTuningUpdateResponseSchema,
          scoped(caller)
        ),
      'Some of the tuning changes were refused.',
      byField('change')
    )
  },

  getStorage(caller: VirtualMachineCaller, hostId: string, uuid: string, signal?: AbortSignal) {
    return emptyRequest(storagePath(hostId, uuid), machineStorageSchema, scoped(caller, signal))
  },

  resizeDisk(caller: VirtualMachineCaller, hostId: string, uuid: string, target: string, bytes: number) {
    return jsonRequestVoid(`${diskPath(hostId, uuid, target)}/resize`, 'POST', { bytes }, scoped(caller))
  },

  startBlockJob(
    caller: VirtualMachineCaller,
    hostId: string,
    uuid: string,
    target: string,
    job: VirtualMachineBlockJobRequest
  ) {
    return jsonRequest(`${diskPath(hostId, uuid, target)}/job`, 'POST', job, blockJobResponseSchema, scoped(caller))
  },

  setBlockJobSpeed(caller: VirtualMachineCaller, hostId: string, uuid: string, target: string, bandwidthMiBs: number) {
    return jsonRequestVoid(`${diskPath(hostId, uuid, target)}/job`, 'PATCH', { bandwidthMiBs }, scoped(caller))
  },

  endBlockJob(caller: VirtualMachineCaller, hostId: string, uuid: string, target: string, pivot: boolean) {
    return requestVoid(`${diskPath(hostId, uuid, target)}/job${pivot ? '?pivot=true' : ''}`, {
      method: 'DELETE',
      ...scoped(caller)
    })
  },

  createCheckpoint(caller: VirtualMachineCaller, hostId: string, uuid: string, input: VirtualMachineCheckpointRequest) {
    return jsonRequest(
      `${storagePath(hostId, uuid)}/checkpoints`,
      'POST',
      input,
      machineCheckpointSchema,
      scoped(caller)
    )
  },

  deleteCheckpoint(
    caller: VirtualMachineCaller,
    hostId: string,
    uuid: string,
    name: string,
    children: 'none' | 'children' | 'children-only'
  ) {
    return requestVoid(
      `${storagePath(hostId, uuid)}/checkpoints/${encodePathSegment(name)}?children=${encodeURIComponent(children)}`,
      { method: 'DELETE', ...scoped(caller) }
    )
  },

  beginBackup(caller: VirtualMachineCaller, hostId: string, uuid: string, input: VirtualMachineBackupRequest) {
    return jsonRequestVoid(`${storagePath(hostId, uuid)}/backup`, 'POST', input, scoped(caller))
  },

  abortJob(caller: VirtualMachineCaller, hostId: string, uuid: string) {
    return requestVoid(`${storagePath(hostId, uuid)}/job`, { method: 'DELETE', ...scoped(caller) })
  },

  freezeFilesystems(caller: VirtualMachineCaller, hostId: string, uuid: string) {
    return jsonRequest(
      `${storagePath(hostId, uuid)}/filesystems/freeze`,
      'POST',
      {},
      filesystemCountSchema,
      scoped(caller)
    )
  },

  thawFilesystems(caller: VirtualMachineCaller, hostId: string, uuid: string) {
    return jsonRequest(
      `${storagePath(hostId, uuid)}/filesystems/thaw`,
      'POST',
      {},
      filesystemCountSchema,
      scoped(caller)
    )
  }
}
