'use server'

import { z } from 'zod'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { routeResourceId } from '@/server/http/route-input'
import { isStoragePoolTargetPath, storagePoolNamePattern } from '@/shared/model/virtual-machines/storage-pool-input'
import { authorizeVirtualMachines } from '../caller'
import { orchestratorVirtualMachinesClient as client } from '../client'
import type {
  CreateStoragePoolInput,
  VirtualMachineStoragePoolAction,
  VirtualMachineStoragePoolActionResponse
} from '@/shared/contracts/virtual-machines'

const target = z.strictObject({ hostId: routeResourceId, poolUuid: z.uuid() })
const createInput = z.strictObject({
  hostId: routeResourceId,
  pool: z.strictObject({
    name: z.string().regex(storagePoolNamePattern),
    type: z.literal('dir'),
    path: z.string().refine(isStoragePoolTargetPath),
    autostart: z.boolean(),
    start: z.boolean()
  })
})
const volumeInput = target.extend({ volumeName: z.string().min(1).max(255) })
const autostartInput = target.extend({ enabled: z.boolean() })

const failure = {
  activate: 'Could not activate the storage pool.',
  deactivate: 'Could not deactivate the storage pool.'
} as const satisfies Record<VirtualMachineStoragePoolAction, string>

const createFieldMessages = {
  'pool.name': 'Use letters, digits, dots, underscores and hyphens, starting with a letter or digit (64 at most).',
  'pool.path': 'Enter an absolute path without “..” segments.'
}

const runPoolAction = (action: VirtualMachineStoragePoolAction, hostId: string, poolUuid: string) =>
  runSafeAction<VirtualMachineStoragePoolActionResponse>(
    async () => {
      const { caller } = await authorizeVirtualMachines('admin')
      const input = parseActionInput(target, { hostId, poolUuid })
      return client.runPoolAction(caller, input.hostId, input.poolUuid, action)
    },
    { fallbackMessage: failure[action] }
  )

/** Starts an inactive storage pool. */
export const activateStoragePoolAction = async (hostId: string, poolUuid: string) =>
  runPoolAction('activate', hostId, poolUuid)

/** Stops an active storage pool. Its volumes and definition stay. */
export const deactivateStoragePoolAction = async (hostId: string, poolUuid: string) =>
  runPoolAction('deactivate', hostId, poolUuid)

export const setStoragePoolAutostartAction = async (hostId: string, poolUuid: string, enabled: boolean) =>
  runSafeAction<VirtualMachineStoragePoolActionResponse>(
    async () => {
      const { caller } = await authorizeVirtualMachines('admin')
      const input = parseActionInput(autostartInput, { hostId, poolUuid, enabled })
      return client.setPoolAutostart(caller, input.hostId, input.poolUuid, input.enabled)
    },
    { fallbackMessage: 'Could not change autostart.' }
  )

/** Removes the definition of an inactive storage pool. The data its volumes hold stays on the host. */
export const removeStoragePoolAction = async (hostId: string, poolUuid: string) =>
  runSafeAction<void>(
    async () => {
      const { caller } = await authorizeVirtualMachines('admin')
      const input = parseActionInput(target, { hostId, poolUuid })
      await client.removePool(caller, input.hostId, input.poolUuid)
    },
    { fallbackMessage: 'Could not remove the storage pool.' }
  )

/** Defines a directory pool on a host, then builds and starts it as asked. A name the host already uses is a conflict. */
export const createStoragePoolAction = async (hostId: string, pool: CreateStoragePoolInput) =>
  runSafeAction<VirtualMachineStoragePoolActionResponse>(
    async () => {
      const { caller } = await authorizeVirtualMachines('admin')
      const input = parseActionInput(createInput, { hostId, pool }, { fieldMessages: createFieldMessages })
      return client.createPool(caller, input.hostId, input.pool)
    },
    { fallbackMessage: 'Could not create the storage pool.' }
  )

/** Deletes a volume and the data it holds on the host. */
export const removeVolumeAction = async (hostId: string, poolUuid: string, volumeName: string) =>
  runSafeAction<void>(
    async () => {
      const { caller } = await authorizeVirtualMachines('admin')
      const input = parseActionInput(volumeInput, { hostId, poolUuid, volumeName })
      await client.removeVolume(caller, input.hostId, input.poolUuid, input.volumeName)
    },
    { fallbackMessage: 'Could not delete the volume.' }
  )

export const createDiskVolumeAction = async (hostId: string, poolUuid: string, name: string, sizeGiB: number) =>
  runSafeAction<void>(
    async () => {
      const { caller } = await authorizeVirtualMachines('admin')
      const input = parseActionInput(
        target.extend({
          name: z.string().regex(/^[A-Za-z0-9](?!.*\.\.)[A-Za-z0-9._-]{0,121}\.(qcow2|raw)$/i),
          sizeGiB: z.number().int().min(1).max(512)
        }),
        { hostId, poolUuid, name, sizeGiB }
      )
      await client.createVolume(caller, input.hostId, input.poolUuid, input.name, input.sizeGiB)
    },
    { fallbackMessage: 'Could not create the disk.' }
  )
