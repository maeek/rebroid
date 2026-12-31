import { machineStorageSchema } from '@rebroid/core/virtual-machines/storage'
import { machineTuningSchema } from '@rebroid/core/virtual-machines/tuning'
import 'server-only'
import { emptyRequest } from '../request'
import { scoped, type VirtualMachineCaller } from './caller'
import { machinePath } from './paths'

/** Reads of a machine's tuning and storage. Every call is for administrators. */
export const machineTuningStorageClient = {
  getTuning(caller: VirtualMachineCaller, hostId: string, uuid: string, signal?: AbortSignal) {
    return emptyRequest(`${machinePath(hostId, uuid)}/tuning`, machineTuningSchema, scoped(caller, signal))
  },

  getStorage(caller: VirtualMachineCaller, hostId: string, uuid: string, signal?: AbortSignal) {
    return emptyRequest(`${machinePath(hostId, uuid)}/storage`, machineStorageSchema, scoped(caller, signal))
  }
}
