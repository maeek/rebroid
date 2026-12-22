'use server'

import { z } from 'zod'
import { runBulk } from '@/server/actions/run-bulk'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { routeResourceId } from '@/server/http/route-input'
import { isStoragePoolTargetPath, storagePoolNamePattern } from '@/shared/model/virtual-machines/storage-pool-input'
import { authorizeAdminChange, recordInventoryChange } from '../admin-change'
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

type PoolTarget = z.infer<typeof target>

const ref = ({ hostId, poolUuid }: PoolTarget) => ({ hostId, id: poolUuid })
const volumeRef = ({ hostId, poolUuid }: PoolTarget, name: string) => ({ hostId, id: `${poolUuid}/${name}`, name })

/** Libvirt takes one change of a host's pools at a time. */
const onePoolAtATime = { concurrency: 1 }

const runPoolAction = (action: VirtualMachineStoragePoolAction, pool: PoolTarget) =>
  runSafeAction<VirtualMachineStoragePoolActionResponse>(
    async () => {
      const account = await authorizeAdminChange()
      const input = parseActionInput(target, pool)
      const changed = await client.runPoolAction(account.caller, input.hostId, input.poolUuid, action)
      recordInventoryChange(account, `pool.${action}`, { ...ref(input), name: changed.pool.name })
      return changed
    },
    { fallbackMessage: failure[action] }
  )

/** Starts inactive storage pools. */
export const activateStoragePoolsAction = async (pools: PoolTarget[]) =>
  runBulk(pools, pool => runPoolAction('activate', pool), onePoolAtATime)

/** Stops active storage pools. Their volumes and definitions stay. */
export const deactivateStoragePoolsAction = async (pools: PoolTarget[]) =>
  runBulk(pools, pool => runPoolAction('deactivate', pool), onePoolAtATime)

const setPoolAutostart = (pool: PoolTarget, enabled: boolean) =>
  runSafeAction<VirtualMachineStoragePoolActionResponse>(
    async () => {
      const account = await authorizeAdminChange()
      const input = parseActionInput(autostartInput, { ...pool, enabled })
      const changed = await client.setPoolAutostart(account.caller, input.hostId, input.poolUuid, input.enabled)
      recordInventoryChange(
        account,
        'pool.autostart',
        { ...ref(input), name: changed.pool.name },
        { enabled: input.enabled }
      )
      return changed
    },
    { fallbackMessage: 'Could not change autostart.' }
  )

export const setStoragePoolsAutostartAction = async (pools: PoolTarget[], enabled: boolean) =>
  runBulk(pools, pool => setPoolAutostart(pool, enabled), onePoolAtATime)

/** Removes the definition of an inactive storage pool. The data its volumes hold stays on the host. */
export const removeStoragePoolAction = async (hostId: string, poolUuid: string) =>
  runSafeAction<void>(
    async () => {
      const account = await authorizeAdminChange()
      const input = parseActionInput(target, { hostId, poolUuid })
      await client.removePool(account.caller, input.hostId, input.poolUuid)
      recordInventoryChange(account, 'pool.delete', ref(input))
    },
    { fallbackMessage: 'Could not remove the storage pool.' }
  )

/** Defines a directory pool on a host, then builds and starts it as asked. A name the host already uses is a conflict. */
export const createStoragePoolAction = async (hostId: string, pool: CreateStoragePoolInput) =>
  runSafeAction<VirtualMachineStoragePoolActionResponse>(
    async () => {
      const account = await authorizeAdminChange()
      const input = parseActionInput(createInput, { hostId, pool }, { fieldMessages: createFieldMessages })
      const created = await client.createPool(account.caller, input.hostId, input.pool)
      recordInventoryChange(account, 'pool.create', {
        hostId: input.hostId,
        id: created.pool.uuid,
        name: created.pool.name
      })
      return created
    },
    { fallbackMessage: 'Could not create the storage pool.' }
  )

const removeVolume = (hostId: string, poolUuid: string, volumeName: string) =>
  runSafeAction<void>(
    async () => {
      const account = await authorizeAdminChange()
      const input = parseActionInput(volumeInput, { hostId, poolUuid, volumeName })
      await client.removeVolume(account.caller, input.hostId, input.poolUuid, input.volumeName)
      recordInventoryChange(account, 'volume.delete', volumeRef(input, input.volumeName), { poolUuid: input.poolUuid })
    },
    { fallbackMessage: 'Could not delete the volume.' }
  )

/**
 * The orchestrator deletes one volume of a pool at a time, and a request's deadline includes its wait. One waiting
 * delete is enough for the pool to be read again only after the last one.
 */
const oneVolumeWaiting = { concurrency: 2 }

/** Deletes volumes of a pool and the data they hold on the host. */
export const removeVolumesAction = async (hostId: string, poolUuid: string, volumeNames: string[]) =>
  runBulk(volumeNames, name => removeVolume(hostId, poolUuid, name), oneVolumeWaiting)

export const createDiskVolumeAction = async (hostId: string, poolUuid: string, name: string, sizeGiB: number) =>
  runSafeAction<void>(
    async () => {
      const account = await authorizeAdminChange()
      const input = parseActionInput(
        target.extend({
          name: z.string().regex(/^[A-Za-z0-9](?!.*\.\.)[A-Za-z0-9._-]{0,121}\.(qcow2|raw)$/i),
          sizeGiB: z.number().int().min(1).max(512)
        }),
        { hostId, poolUuid, name, sizeGiB }
      )
      await client.createVolume(account.caller, input.hostId, input.poolUuid, input.name, input.sizeGiB)
      recordInventoryChange(account, 'volume.create', volumeRef(input, input.name), {
        poolUuid: input.poolUuid,
        sizeGiB: input.sizeGiB
      })
    },
    { fallbackMessage: 'Could not create the disk.' }
  )
