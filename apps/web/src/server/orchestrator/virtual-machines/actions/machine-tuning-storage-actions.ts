'use server'

import {
  beginBackupSchema,
  blockJobResponseSchema,
  blockJobSpeedSchema,
  checkpointNameSchema,
  createCheckpointSchema,
  diskTargetSchema,
  filesystemCountSchema,
  machineCheckpointSchema,
  resizeDiskSchema,
  startBlockJobSchema
} from '@rebroid/core/virtual-machines/storage'
import { machineTuningUpdateResponseSchema, updateMachineTuningSchema } from '@rebroid/core/virtual-machines/tuning'
import { z } from 'zod'
import { serverAction } from '@/server/actions/server-action'
import { routeResourceId } from '@/server/http/route-input'
import { encodePathSegment } from '../../path-segment'
import { jsonRequest, jsonRequestVoid, requestVoid } from '../../request'
import { authorizeVirtualMachines, scoped } from '../caller'
import { machinePath } from '../paths'
import { byField, refusedAsFieldErrors } from '../refused-changes'

const target = z.strictObject({ hostId: routeResourceId, uuid: z.uuid() })
const diskOf = target.extend({ disk: diskTargetSchema })

const storagePath = ({ hostId, uuid }: z.infer<typeof target>) => `${machinePath(hostId, uuid)}/storage`
const diskPath = ({ disk, ...machine }: z.infer<typeof diskOf>) =>
  `${storagePath(machine)}/disks/${encodePathSegment(disk)}`

/** Everything here is for administrators. */
const access = () => authorizeVirtualMachines('admin')

/** Applies tuning changes in one scope. A refused part comes back as a field error keyed by its path. */
export const updateVirtualMachineTuningAction = serverAction({
  access,
  input: target.extend({ change: updateMachineTuningSchema }),
  run: ({ hostId, uuid, change }, { caller }) =>
    refusedAsFieldErrors(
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
    ),
  failure: 'Could not apply the tuning.'
})

/** Grows a running machine's disk to `bytes`. */
export const resizeVirtualMachineDiskAction = serverAction({
  access,
  input: diskOf.extend(resizeDiskSchema.shape),
  run: ({ bytes, ...disk }, { caller }) =>
    jsonRequestVoid(`${diskPath(disk)}/resize`, 'POST', { bytes }, scoped(caller)),
  failure: 'Could not resize the disk.'
})

/** Starts a pull, rebase, commit or copy on a running machine's disk. */
export const startVirtualMachineBlockJobAction = serverAction({
  access,
  input: diskOf.extend({ job: startBlockJobSchema }),
  run: ({ job, ...disk }, { caller }) =>
    jsonRequest(`${diskPath(disk)}/job`, 'POST', job, blockJobResponseSchema, scoped(caller)),
  failure: 'Could not start the disk job.'
})

/** Changes a block job's speed limit; 0 removes it. */
export const setVirtualMachineBlockJobSpeedAction = serverAction({
  access,
  input: diskOf.extend(blockJobSpeedSchema.shape),
  run: ({ bandwidthMiBs, ...disk }, { caller }) =>
    jsonRequestVoid(`${diskPath(disk)}/job`, 'PATCH', { bandwidthMiBs }, scoped(caller)),
  failure: 'Could not change the job speed.'
})

/** Ends a block job; `pivot` switches a ready copy or active commit over to its new image. */
export const endVirtualMachineBlockJobAction = serverAction({
  access,
  input: diskOf.extend({ pivot: z.boolean() }),
  run: ({ pivot, ...disk }, { caller }) =>
    requestVoid(`${diskPath(disk)}/job${pivot ? '?pivot=true' : ''}`, { method: 'DELETE', ...scoped(caller) }),
  failure: 'Could not end the disk job.'
})

export const createVirtualMachineCheckpointAction = serverAction({
  access,
  input: target.extend({ request: createCheckpointSchema }),
  run: ({ request, ...machine }, { caller }) =>
    jsonRequest(`${storagePath(machine)}/checkpoints`, 'POST', request, machineCheckpointSchema, scoped(caller)),
  failure: 'Could not create the checkpoint.'
})

export const deleteVirtualMachineCheckpointAction = serverAction({
  access,
  input: target.extend({ name: checkpointNameSchema, children: z.enum(['none', 'children', 'children-only']) }),
  run: ({ name, children, ...machine }, { caller }) =>
    requestVoid(`${storagePath(machine)}/checkpoints/${encodePathSegment(name)}?children=${children}`, {
      method: 'DELETE',
      ...scoped(caller)
    }),
  failure: 'Could not delete the checkpoint.'
})

/** Starts a push-mode backup into a directory on the machine's host. */
export const beginVirtualMachineBackupAction = serverAction({
  access,
  input: target.extend({ request: beginBackupSchema }),
  run: ({ request, ...machine }, { caller }) =>
    jsonRequestVoid(`${storagePath(machine)}/backup`, 'POST', request, scoped(caller)),
  failure: 'Could not start the backup.'
})

/** Cancels the machine's running job, such as a backup. */
export const abortVirtualMachineJobAction = serverAction({
  access,
  input: target,
  run: (machine, { caller }) => requestVoid(`${storagePath(machine)}/job`, { method: 'DELETE', ...scoped(caller) }),
  failure: 'Could not cancel the job.'
})

/** Freezes or thaws the guest's filesystems through the guest agent. */
export const setVirtualMachineFilesystemsFrozenAction = serverAction({
  access,
  input: target.extend({ frozen: z.boolean() }),
  run: ({ frozen, ...machine }, { caller }) =>
    jsonRequest(
      `${storagePath(machine)}/filesystems/${frozen ? 'freeze' : 'thaw'}`,
      'POST',
      {},
      filesystemCountSchema,
      scoped(caller)
    ),
  failure: 'Could not change the guest filesystems.'
})
