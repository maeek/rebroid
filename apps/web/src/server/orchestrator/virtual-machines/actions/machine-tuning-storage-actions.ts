'use server'

import { z } from 'zod'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { routeResourceId } from '@/server/http/route-input'
import { authorizeVirtualMachines } from '../caller'
import { machineTuningStorageClient as client } from '../machine-tuning-storage-client'
import type {
  VirtualMachineBackupRequest,
  VirtualMachineBlockJobRequest,
  VirtualMachineCheckpoint,
  VirtualMachineCheckpointRequest,
  VirtualMachineTuningChange,
  VirtualMachineTuningUpdate
} from '@/shared/contracts/virtual-machines'

const target = z.strictObject({ hostId: routeResourceId, uuid: z.uuid() })
const diskTarget = z.string().regex(/^[a-z][a-z0-9]{0,31}$/)
const checkpointName = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/)
/** An absolute host path without `..` segments. */
const hostPath = z
  .string()
  .max(4096)
  .regex(/^\//)
  .refine(path => !path.split('/').includes('..'))
const count = z.number().int().nonnegative()
const cpus = z.array(count).max(4096)
const numbers = z.record(z.string(), z.number().int())
const bandwidth = z.strictObject({
  average: z.number().int().positive(),
  peak: count,
  burst: count,
  floor: count.optional()
})
const lifecycleAction = z.enum([
  'destroy',
  'restart',
  'rename-restart',
  'preserve',
  'coredump-destroy',
  'coredump-restart'
])

const tuningChange = z.strictObject({
  scope: z.enum(['live', 'config', 'both']),
  vcpus: z.number().int().positive().optional(),
  vcpuPins: z
    .array(z.strictObject({ vcpu: count, cpus }))
    .max(512)
    .optional(),
  emulatorPin: cpus.optional(),
  iothreadPins: z
    .array(z.strictObject({ id: z.number().int().positive(), cpus }))
    .max(512)
    .optional(),
  addIothreads: z.array(z.number().int().positive()).max(64).optional(),
  removeIothreads: z.array(z.number().int().positive()).max(64).optional(),
  memoryKib: z.number().int().min(1024).optional(),
  memoryStatsPeriod: count.optional(),
  scheduler: numbers.optional(),
  memoryLimits: z.record(z.string(), z.number().int().nullable()).optional(),
  numa: z
    .strictObject({
      mode: z.enum(['strict', 'preferred', 'interleave', 'restrictive']).optional(),
      nodeset: z.array(count).max(1024).optional()
    })
    .optional(),
  interfaces: z
    .array(
      z.strictObject({
        mac: z.string().regex(/^[0-9a-fA-F]{2}(:[0-9a-fA-F]{2}){5}$/),
        inbound: bandwidth.nullable().optional(),
        outbound: bandwidth.nullable().optional()
      })
    )
    .max(64)
    .optional(),
  disks: z
    .array(z.strictObject({ target: diskTarget, limits: numbers.optional(), groupName: z.string().max(64).optional() }))
    .max(64)
    .optional(),
  lifecycle: z
    .strictObject({
      poweroff: lifecycleAction.optional(),
      reboot: lifecycleAction.optional(),
      crash: lifecycleAction.optional()
    })
    .optional()
})

const blockJob = z.strictObject({
  kind: z.enum(['pull', 'rebase', 'commit', 'copy']),
  bandwidthMiBs: count.optional(),
  base: count.nullable().optional(),
  top: count.optional(),
  active: z.boolean().optional(),
  destination: z.strictObject({ path: hostPath, format: z.enum(['qcow2', 'raw']) }).optional(),
  shallow: z.boolean().optional(),
  reuseExternal: z.boolean().optional()
})

const diskChoice = z.strictObject({ target: diskTarget, include: z.boolean() })

const checkpoint = z.strictObject({
  name: checkpointName,
  description: z.string().trim().max(1000).optional(),
  disks: z.array(diskChoice).max(64).optional(),
  quiesce: z.boolean().optional()
})

const backup = z.strictObject({
  disks: z.array(diskChoice).min(1).max(64),
  destinationDir: hostPath,
  incrementalFrom: checkpointName.optional(),
  checkpointName: checkpointName.optional()
})

/** Applies tuning changes in one scope. A refused part comes back as a field error keyed by its path. Administrators. */
export const updateVirtualMachineTuningAction = async (
  hostId: string,
  uuid: string,
  change: VirtualMachineTuningChange
) =>
  runSafeAction<VirtualMachineTuningUpdate>(
    async () => {
      const { caller } = await authorizeVirtualMachines('admin')
      const input = parseActionInput(target.extend({ change: tuningChange }), { hostId, uuid, change })
      return client.updateTuning(caller, input.hostId, input.uuid, input.change)
    },
    { fallbackMessage: 'Could not apply the tuning.' }
  )

/** Grows a running machine's disk to `bytes`. Administrators. */
export const resizeVirtualMachineDiskAction = async (hostId: string, uuid: string, disk: string, bytes: number) =>
  runSafeAction<void>(
    async () => {
      const { caller } = await authorizeVirtualMachines('admin')
      const input = parseActionInput(target.extend({ disk: diskTarget, bytes: z.number().int().positive() }), {
        hostId,
        uuid,
        disk,
        bytes
      })
      await client.resizeDisk(caller, input.hostId, input.uuid, input.disk, input.bytes)
    },
    { fallbackMessage: 'Could not resize the disk.' }
  )

/** Starts a pull, rebase, commit or copy on a running machine's disk. Administrators. */
export const startVirtualMachineBlockJobAction = async (
  hostId: string,
  uuid: string,
  disk: string,
  job: VirtualMachineBlockJobRequest
) =>
  runSafeAction(
    async () => {
      const { caller } = await authorizeVirtualMachines('admin')
      const input = parseActionInput(target.extend({ disk: diskTarget, job: blockJob }), { hostId, uuid, disk, job })
      return client.startBlockJob(caller, input.hostId, input.uuid, input.disk, input.job)
    },
    { fallbackMessage: 'Could not start the disk job.' }
  )

/** Changes a block job's speed limit; 0 removes it. Administrators. */
export const setVirtualMachineBlockJobSpeedAction = async (
  hostId: string,
  uuid: string,
  disk: string,
  bandwidthMiBs: number
) =>
  runSafeAction<void>(
    async () => {
      const { caller } = await authorizeVirtualMachines('admin')
      const input = parseActionInput(target.extend({ disk: diskTarget, bandwidthMiBs: count }), {
        hostId,
        uuid,
        disk,
        bandwidthMiBs
      })
      await client.setBlockJobSpeed(caller, input.hostId, input.uuid, input.disk, input.bandwidthMiBs)
    },
    { fallbackMessage: 'Could not change the job speed.' }
  )

/** Ends a block job; `pivot` switches a ready copy or active commit over to its new image. Administrators. */
export const endVirtualMachineBlockJobAction = async (hostId: string, uuid: string, disk: string, pivot: boolean) =>
  runSafeAction<void>(
    async () => {
      const { caller } = await authorizeVirtualMachines('admin')
      const input = parseActionInput(target.extend({ disk: diskTarget, pivot: z.boolean() }), {
        hostId,
        uuid,
        disk,
        pivot
      })
      await client.endBlockJob(caller, input.hostId, input.uuid, input.disk, input.pivot)
    },
    { fallbackMessage: 'Could not end the disk job.' }
  )

export const createVirtualMachineCheckpointAction = async (
  hostId: string,
  uuid: string,
  request: VirtualMachineCheckpointRequest
) =>
  runSafeAction<VirtualMachineCheckpoint>(
    async () => {
      const { caller } = await authorizeVirtualMachines('admin')
      const input = parseActionInput(target.extend({ request: checkpoint }), { hostId, uuid, request })
      return client.createCheckpoint(caller, input.hostId, input.uuid, input.request)
    },
    { fallbackMessage: 'Could not create the checkpoint.' }
  )

export const deleteVirtualMachineCheckpointAction = async (
  hostId: string,
  uuid: string,
  name: string,
  children: 'none' | 'children' | 'children-only'
) =>
  runSafeAction<void>(
    async () => {
      const { caller } = await authorizeVirtualMachines('admin')
      const input = parseActionInput(
        target.extend({ name: checkpointName, children: z.enum(['none', 'children', 'children-only']) }),
        { hostId, uuid, name, children }
      )
      await client.deleteCheckpoint(caller, input.hostId, input.uuid, input.name, input.children)
    },
    { fallbackMessage: 'Could not delete the checkpoint.' }
  )

/** Starts a push-mode backup into a directory on the machine's host. Administrators. */
export const beginVirtualMachineBackupAction = async (
  hostId: string,
  uuid: string,
  request: VirtualMachineBackupRequest
) =>
  runSafeAction<void>(
    async () => {
      const { caller } = await authorizeVirtualMachines('admin')
      const input = parseActionInput(target.extend({ request: backup }), { hostId, uuid, request })
      await client.beginBackup(caller, input.hostId, input.uuid, input.request)
    },
    { fallbackMessage: 'Could not start the backup.' }
  )

/** Cancels the machine's running job, such as a backup. Administrators. */
export const abortVirtualMachineJobAction = async (hostId: string, uuid: string) =>
  runSafeAction<void>(
    async () => {
      const { caller } = await authorizeVirtualMachines('admin')
      const input = parseActionInput(target, { hostId, uuid })
      await client.abortJob(caller, input.hostId, input.uuid)
    },
    { fallbackMessage: 'Could not cancel the job.' }
  )

/** Freezes or thaws the guest's filesystems through the guest agent. Administrators. */
export const setVirtualMachineFilesystemsFrozenAction = async (hostId: string, uuid: string, frozen: boolean) =>
  runSafeAction<{ count: number }>(
    async () => {
      const { caller } = await authorizeVirtualMachines('admin')
      const input = parseActionInput(target.extend({ frozen: z.boolean() }), { hostId, uuid, frozen })
      return input.frozen
        ? client.freezeFilesystems(caller, input.hostId, input.uuid)
        : client.thawFilesystems(caller, input.hostId, input.uuid)
    },
    { fallbackMessage: 'Could not change the guest filesystems.' }
  )
