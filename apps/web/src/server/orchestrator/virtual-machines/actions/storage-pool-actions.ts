'use server'

import { approveGuestToolsSchema, downloadGuestToolsSchema } from '@rebroid/core/virtual-machines/guest-tools'
import {
  createDiskVolumeSchema,
  createStoragePoolSchema,
  setStoragePoolAutostartSchema
} from '@rebroid/core/virtual-machines/storage'
import { z } from 'zod'
import { runBulk } from '@/server/actions/run-bulk'
import { serverAction } from '@/server/actions/server-action'
import { routeResourceId } from '@/server/http/route-input'
import { authorizeAdminChange, recordInventoryChange } from '../admin-change'
import { orchestratorVirtualMachinesClient as client } from '../client'
import type { VirtualMachineStoragePoolAction } from '@/shared/contracts/virtual-machines'

const target = z.strictObject({ hostId: routeResourceId, poolUuid: z.uuid() })
const volumeTarget = target.extend({ volumeName: z.string().min(1).max(255) })

type PoolTarget = z.infer<typeof target>

const ref = ({ hostId, poolUuid }: PoolTarget) => ({ hostId, id: poolUuid })
const volumeRef = ({ hostId, poolUuid }: PoolTarget, name: string) => ({ hostId, id: `${poolUuid}/${name}`, name })

/** Libvirt takes one change of a host's pools at a time. */
const onePoolAtATime = { concurrency: 1 }

const poolAction = (action: VirtualMachineStoragePoolAction, failure: string) =>
  serverAction({
    access: authorizeAdminChange,
    input: target,
    run: async (pool, account) => {
      const changed = await client.runPoolAction(account.caller, pool.hostId, pool.poolUuid, action)
      recordInventoryChange(account, `pool.${action}`, { ...ref(pool), name: changed.pool.name })
      return changed
    },
    failure
  })
const activatePool = poolAction('activate', 'Could not start the storage.')
const deactivatePool = poolAction('deactivate', 'Could not stop the storage.')

/** Starts inactive storage pools. */
export const activateStoragePoolsAction = async (pools: PoolTarget[]) => runBulk(pools, activatePool, onePoolAtATime)

/** Stops active storage pools. Their volumes and definitions stay. */
export const deactivateStoragePoolsAction = async (pools: PoolTarget[]) =>
  runBulk(pools, deactivatePool, onePoolAtATime)

const setPoolAutostart = serverAction({
  access: authorizeAdminChange,
  input: target.extend(setStoragePoolAutostartSchema.shape),
  run: async ({ enabled, ...pool }, account) => {
    const changed = await client.setPoolAutostart(account.caller, pool.hostId, pool.poolUuid, enabled)
    recordInventoryChange(account, 'pool.autostart', { ...ref(pool), name: changed.pool.name }, { enabled })
    return changed
  },
  failure: 'Could not change autostart.'
})

export const setStoragePoolsAutostartAction = async (pools: PoolTarget[], enabled: boolean) =>
  runBulk(pools, pool => setPoolAutostart({ ...pool, enabled }), onePoolAtATime)

/** Removes the definition of an inactive storage pool. The data its volumes hold stays on the host. */
export const removeStoragePoolAction = serverAction({
  access: authorizeAdminChange,
  input: target,
  run: async (pool, account) => {
    await client.removePool(account.caller, pool.hostId, pool.poolUuid)
    recordInventoryChange(account, 'pool.delete', ref(pool))
  },
  failure: 'Could not remove the storage.'
})

/** Defines a directory pool on a host, then builds and starts it as asked. A name the host already uses is a conflict. */
export const createStoragePoolAction = serverAction({
  access: authorizeAdminChange,
  input: z.strictObject({ hostId: routeResourceId, pool: createStoragePoolSchema }),
  invalid: {
    fieldMessages: {
      'pool.name': 'Use letters, digits, dots, underscores and hyphens, starting with a letter or digit (64 at most).',
      'pool.path': 'Enter an absolute path without “..” segments.'
    }
  },
  run: async ({ hostId, pool }, account) => {
    const created = await client.createPool(account.caller, hostId, pool)
    recordInventoryChange(account, 'pool.create', { hostId, id: created.pool.uuid, name: created.pool.name })
    return created
  },
  failure: 'Could not add the storage.'
})

const removeVolume = serverAction({
  access: authorizeAdminChange,
  input: volumeTarget,
  run: async ({ hostId, poolUuid, volumeName }, account) => {
    await client.removeVolume(account.caller, hostId, poolUuid, volumeName)
    recordInventoryChange(account, 'volume.delete', volumeRef({ hostId, poolUuid }, volumeName), { poolUuid })
  },
  failure: 'Could not delete the volume.'
})

/**
 * The orchestrator deletes one volume of a pool at a time, and a request's deadline includes its wait. One waiting
 * delete is enough for the pool to be read again only after the last one.
 */
const oneVolumeWaiting = { concurrency: 2 }

/** Deletes volumes of a pool and the data they hold on the host. */
export const removeVolumesAction = async (hostId: string, poolUuid: string, volumeNames: string[]) =>
  runBulk(volumeNames, volumeName => removeVolume({ hostId, poolUuid, volumeName }), oneVolumeWaiting)

export const createDiskVolumeAction = serverAction({
  access: authorizeAdminChange,
  input: target.extend(createDiskVolumeSchema.shape),
  run: async ({ hostId, poolUuid, name, sizeGiB }, account) => {
    await client.createVolume(account.caller, hostId, poolUuid, name, sizeGiB)
    recordInventoryChange(account, 'volume.create', volumeRef({ hostId, poolUuid }, name), { poolUuid, sizeGiB })
  },
  failure: 'Could not create the disk.'
})

/** Approves an ISO image as guest tools for the machines of its host, or takes that back. */
export const approveGuestToolsAction = serverAction({
  access: authorizeAdminChange,
  input: volumeTarget.extend(approveGuestToolsSchema.shape),
  run: async ({ hostId, poolUuid, volumeName, approved }, account) => {
    await client.approveGuestTools(account.caller, hostId, poolUuid, volumeName, approved)
    recordInventoryChange(account, 'volume.guest_tools', volumeRef({ hostId, poolUuid }, volumeName), {
      poolUuid,
      enabled: approved
    })
  },
  failure: 'Could not change the guest tools.'
})

/** Starts the download of an ISO image that becomes guest tools once it is complete. */
export const downloadGuestToolsAction = serverAction({
  access: authorizeAdminChange,
  input: target.extend(downloadGuestToolsSchema.shape),
  run: async ({ hostId, poolUuid, ...download }, account) => {
    const started = await client.downloadGuestTools(account.caller, hostId, poolUuid, download)
    recordInventoryChange(account, 'volume.guest_tools_download', volumeRef({ hostId, poolUuid }, started.volume), {
      poolUuid,
      url: download.url
    })
    return started
  },
  failure: 'Could not download the guest tools.'
})
