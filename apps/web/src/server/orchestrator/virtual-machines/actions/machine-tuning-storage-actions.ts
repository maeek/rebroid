'use server'

import {
  beginBackupSchema,
  blockJobSpeedSchema,
  checkpointNameSchema,
  createCheckpointSchema,
  diskTargetSchema,
  resizeDiskSchema,
  startBlockJobSchema
} from '@rebroid/core/virtual-machines/storage'
import { updateMachineTuningSchema } from '@rebroid/core/virtual-machines/tuning'
import { z } from 'zod'
import { serverAction } from '@/server/actions/server-action'
import { routeResourceId } from '@/server/http/route-input'
import { authorizeVirtualMachines } from '../caller'
import { machineTuningStorageClient as client } from '../machine-tuning-storage-client'

const target = z.strictObject({ hostId: routeResourceId, uuid: z.uuid() })
const diskOf = target.extend({ disk: diskTargetSchema })

/** Everything here is for administrators. */
const access = () => authorizeVirtualMachines('admin')

/** Applies tuning changes in one scope. A refused part comes back as a field error keyed by its path. */
export const updateVirtualMachineTuningAction = serverAction({
  access,
  input: target.extend({ change: updateMachineTuningSchema }),
  run: ({ hostId, uuid, change }, { caller }) => client.updateTuning(caller, hostId, uuid, change),
  failure: 'Could not apply the tuning.'
})

/** Grows a running machine's disk to `bytes`. */
export const resizeVirtualMachineDiskAction = serverAction({
  access,
  input: diskOf.extend(resizeDiskSchema.shape),
  run: ({ hostId, uuid, disk, bytes }, { caller }) => client.resizeDisk(caller, hostId, uuid, disk, bytes),
  failure: 'Could not resize the disk.'
})

/** Starts a pull, rebase, commit or copy on a running machine's disk. */
export const startVirtualMachineBlockJobAction = serverAction({
  access,
  input: diskOf.extend({ job: startBlockJobSchema }),
  run: ({ hostId, uuid, disk, job }, { caller }) => client.startBlockJob(caller, hostId, uuid, disk, job),
  failure: 'Could not start the disk job.'
})

/** Changes a block job's speed limit; 0 removes it. */
export const setVirtualMachineBlockJobSpeedAction = serverAction({
  access,
  input: diskOf.extend(blockJobSpeedSchema.shape),
  run: ({ hostId, uuid, disk, bandwidthMiBs }, { caller }) =>
    client.setBlockJobSpeed(caller, hostId, uuid, disk, bandwidthMiBs),
  failure: 'Could not change the job speed.'
})

/** Ends a block job; `pivot` switches a ready copy or active commit over to its new image. */
export const endVirtualMachineBlockJobAction = serverAction({
  access,
  input: diskOf.extend({ pivot: z.boolean() }),
  run: ({ hostId, uuid, disk, pivot }, { caller }) => client.endBlockJob(caller, hostId, uuid, disk, pivot),
  failure: 'Could not end the disk job.'
})

export const createVirtualMachineCheckpointAction = serverAction({
  access,
  input: target.extend({ request: createCheckpointSchema }),
  run: ({ hostId, uuid, request }, { caller }) => client.createCheckpoint(caller, hostId, uuid, request),
  failure: 'Could not create the checkpoint.'
})

export const deleteVirtualMachineCheckpointAction = serverAction({
  access,
  input: target.extend({ name: checkpointNameSchema, children: z.enum(['none', 'children', 'children-only']) }),
  run: ({ hostId, uuid, name, children }, { caller }) => client.deleteCheckpoint(caller, hostId, uuid, name, children),
  failure: 'Could not delete the checkpoint.'
})

/** Starts a push-mode backup into a directory on the machine's host. */
export const beginVirtualMachineBackupAction = serverAction({
  access,
  input: target.extend({ request: beginBackupSchema }),
  run: ({ hostId, uuid, request }, { caller }) => client.beginBackup(caller, hostId, uuid, request),
  failure: 'Could not start the backup.'
})

/** Cancels the machine's running job, such as a backup. */
export const abortVirtualMachineJobAction = serverAction({
  access,
  input: target,
  run: ({ hostId, uuid }, { caller }) => client.abortJob(caller, hostId, uuid),
  failure: 'Could not cancel the job.'
})

/** Freezes or thaws the guest's filesystems through the guest agent. */
export const setVirtualMachineFilesystemsFrozenAction = serverAction({
  access,
  input: target.extend({ frozen: z.boolean() }),
  run: ({ hostId, uuid, frozen }, { caller }) =>
    frozen ? client.freezeFilesystems(caller, hostId, uuid) : client.thawFilesystems(caller, hostId, uuid),
  failure: 'Could not change the guest filesystems.'
})
