import {
  blockJobResponseSchema,
  filesystemCountSchema,
  machineCheckpointSchema,
  machineStorageSchema
} from '@rebroid/core/virtual-machines/storage'
import { machineTuningSchema, machineTuningUpdateResponseSchema } from '@rebroid/core/virtual-machines/tuning'
import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { encodePathSegment } from '../path-segment'
import { emptyRequest, jsonRequest, jsonRequestVoid, OrchestratorRequestError, requestVoid } from '../request'
import { virtualMachineCallerHeaders, type VirtualMachineCaller } from './caller'
import type {
  VirtualMachineBackupRequest,
  VirtualMachineBlockJobRequest,
  VirtualMachineCheckpointRequest,
  VirtualMachineTuningChange
} from '@/shared/contracts/virtual-machines'

const machinePath = (hostId: string, uuid: string) =>
  `/virtual-machines/hosts/${encodePathSegment(hostId)}/machines/${encodePathSegment(uuid)}`
const storagePath = (hostId: string, uuid: string) => `${machinePath(hostId, uuid)}/storage`
const diskPath = (hostId: string, uuid: string, target: string) =>
  `${storagePath(hostId, uuid)}/disks/${encodePathSegment(target)}`

const headers = (caller: VirtualMachineCaller) => ({ headers: virtualMachineCallerHeaders(caller) })

/** A machine's tuning and storage, through the orchestrator. Every call is for administrators. */
export const machineTuningStorageClient = {
  getTuning(caller: VirtualMachineCaller, hostId: string, uuid: string, signal?: AbortSignal) {
    return emptyRequest(`${machinePath(hostId, uuid)}/tuning`, machineTuningSchema, { ...headers(caller), signal })
  },

  /**
   * Applies tuning changes one libvirt call at a time. A refused part comes back as a 422 `PublicActionError` whose
   * `fieldErrors` are keyed by the part's path in the change, such as `vcpuPins.0.cpus`.
   */
  async updateTuning(caller: VirtualMachineCaller, hostId: string, uuid: string, change: VirtualMachineTuningChange) {
    try {
      return await jsonRequest(
        `${machinePath(hostId, uuid)}/tuning`,
        'PATCH',
        change,
        machineTuningUpdateResponseSchema,
        headers(caller)
      )
    } catch (error) {
      const refused = error instanceof OrchestratorRequestError ? error.details?.definitionErrors : undefined
      if (!refused) throw error
      const fieldErrors: Record<string, string[]> = {}
      for (const { field, code } of refused) (fieldErrors[field ?? 'change'] ??= []).push(code)
      throw new PublicActionError('Some of the tuning changes were refused.', {
        code: 'validation',
        status: 422,
        fieldErrors
      })
    }
  },

  getStorage(caller: VirtualMachineCaller, hostId: string, uuid: string, signal?: AbortSignal) {
    return emptyRequest(storagePath(hostId, uuid), machineStorageSchema, { ...headers(caller), signal })
  },

  resizeDisk(caller: VirtualMachineCaller, hostId: string, uuid: string, target: string, bytes: number) {
    return jsonRequestVoid(`${diskPath(hostId, uuid, target)}/resize`, 'POST', { bytes }, headers(caller))
  },

  startBlockJob(
    caller: VirtualMachineCaller,
    hostId: string,
    uuid: string,
    target: string,
    job: VirtualMachineBlockJobRequest
  ) {
    return jsonRequest(`${diskPath(hostId, uuid, target)}/job`, 'POST', job, blockJobResponseSchema, headers(caller))
  },

  setBlockJobSpeed(caller: VirtualMachineCaller, hostId: string, uuid: string, target: string, bandwidthMiBs: number) {
    return jsonRequestVoid(`${diskPath(hostId, uuid, target)}/job`, 'PATCH', { bandwidthMiBs }, headers(caller))
  },

  endBlockJob(caller: VirtualMachineCaller, hostId: string, uuid: string, target: string, pivot: boolean) {
    return requestVoid(`${diskPath(hostId, uuid, target)}/job${pivot ? '?pivot=true' : ''}`, {
      method: 'DELETE',
      ...headers(caller)
    })
  },

  createCheckpoint(caller: VirtualMachineCaller, hostId: string, uuid: string, input: VirtualMachineCheckpointRequest) {
    return jsonRequest(
      `${storagePath(hostId, uuid)}/checkpoints`,
      'POST',
      input,
      machineCheckpointSchema,
      headers(caller)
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
      { method: 'DELETE', ...headers(caller) }
    )
  },

  beginBackup(caller: VirtualMachineCaller, hostId: string, uuid: string, input: VirtualMachineBackupRequest) {
    return jsonRequestVoid(`${storagePath(hostId, uuid)}/backup`, 'POST', input, headers(caller))
  },

  abortJob(caller: VirtualMachineCaller, hostId: string, uuid: string) {
    return requestVoid(`${storagePath(hostId, uuid)}/job`, { method: 'DELETE', ...headers(caller) })
  },

  freezeFilesystems(caller: VirtualMachineCaller, hostId: string, uuid: string) {
    return jsonRequest(
      `${storagePath(hostId, uuid)}/filesystems/freeze`,
      'POST',
      {},
      filesystemCountSchema,
      headers(caller)
    )
  },

  thawFilesystems(caller: VirtualMachineCaller, hostId: string, uuid: string) {
    return jsonRequest(
      `${storagePath(hostId, uuid)}/filesystems/thaw`,
      'POST',
      {},
      filesystemCountSchema,
      headers(caller)
    )
  }
}
