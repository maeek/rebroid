'use server'

import {
  approveGuestToolsSchema,
  downloadGuestToolsSchema,
  guestToolsDownloadSchema
} from '@rebroid/core/virtual-machines/guest-tools'
import {
  createDiskVolumeSchema,
  createStoragePoolSchema,
  setStoragePoolAutostartSchema,
  storagePoolActionResponseSchema
} from '@rebroid/core/virtual-machines/storage'
import { z } from 'zod'
import { runBulk } from '@/server/actions/run-bulk'
import { serverAction } from '@/server/actions/server-action'
import { routeResourceId } from '@/server/http/route-input'
import { encodePathSegment } from '../../path-segment'
import { emptyRequest, jsonRequest, jsonRequestVoid, requestVoid } from '../../request'
import { authorizeAdminChange, recordInventoryChange } from '../admin-change'
import { scoped } from '../caller'
import { hostPath } from '../paths'
import type { VirtualMachineStoragePoolAction } from '@/shared/contracts/virtual-machines'

const target = z.strictObject({ hostId: routeResourceId, poolUuid: z.uuid() })
const volumeTarget = target.extend({ volumeName: z.string().min(1).max(255) })

type PoolTarget = z.infer<typeof target>
type VolumeTarget = z.infer<typeof volumeTarget>

const ref = ({ hostId, poolUuid }: PoolTarget) => ({ hostId, id: poolUuid })
const volumeRef = ({ hostId, poolUuid }: PoolTarget, name: string) => ({ hostId, id: `${poolUuid}/${name}`, name })

const poolPath = ({ hostId, poolUuid }: PoolTarget) =>
  `${hostPath(hostId)}/storage-pools/${encodePathSegment(poolUuid)}`
const volumePath = ({ volumeName, ...pool }: VolumeTarget) =>
  `${poolPath(pool)}/volumes/${encodePathSegment(volumeName)}`

/** Libvirt takes one change of a host's pools at a time. */
const onePoolAtATime = { concurrency: 1 }

const poolAction = (action: VirtualMachineStoragePoolAction, failure: string) =>
  serverAction({
    access: authorizeAdminChange,
    input: target,
    run: async (pool, account) => {
      const changed = await emptyRequest(`${poolPath(pool)}/actions/${action}`, storagePoolActionResponseSchema, {
        method: 'POST',
        ...scoped(account.caller)
      })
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
    const changed = await jsonRequest(
      `${poolPath(pool)}/autostart`,
      'PUT',
      { enabled },
      storagePoolActionResponseSchema,
      scoped(account.caller)
    )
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
    await requestVoid(poolPath(pool), { method: 'DELETE', ...scoped(account.caller) })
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
    const created = await jsonRequest(
      `${hostPath(hostId)}/storage-pools`,
      'POST',
      pool,
      storagePoolActionResponseSchema,
      scoped(account.caller)
    )
    recordInventoryChange(account, 'pool.create', { hostId, id: created.pool.uuid, name: created.pool.name })
    return created
  },
  failure: 'Could not add the storage.'
})

/** A delete may take 30 s, wait as long for another one of the same pool, and then read the pool again. */
const volumeDeleteTimeoutMs = 75_000

const removeVolume = serverAction({
  access: authorizeAdminChange,
  input: volumeTarget,
  run: async (volume, account) => {
    await requestVoid(volumePath(volume), {
      method: 'DELETE',
      timeoutMs: volumeDeleteTimeoutMs,
      ...scoped(account.caller)
    })
    recordInventoryChange(account, 'volume.delete', volumeRef(volume, volume.volumeName), { poolUuid: volume.poolUuid })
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
  run: async ({ name, sizeGiB, ...pool }, account) => {
    await jsonRequestVoid(`${poolPath(pool)}/volumes`, 'POST', { name, sizeGiB }, scoped(account.caller))
    recordInventoryChange(account, 'volume.create', volumeRef(pool, name), { poolUuid: pool.poolUuid, sizeGiB })
  },
  failure: 'Could not create the disk.'
})

/** Approves an ISO image as guest tools for the machines of its host, or takes that back. */
export const approveGuestToolsAction = serverAction({
  access: authorizeAdminChange,
  input: volumeTarget.extend(approveGuestToolsSchema.shape),
  run: async ({ approved, ...volume }, account) => {
    await jsonRequestVoid(`${volumePath(volume)}/guest-tools`, 'PUT', { approved }, scoped(account.caller))
    recordInventoryChange(account, 'volume.guest_tools', volumeRef(volume, volume.volumeName), {
      poolUuid: volume.poolUuid,
      enabled: approved
    })
  },
  failure: 'Could not change the guest tools.'
})

/** The orchestrator waits 20 s for the server behind a link. */
const downloadAnswerTimeoutMs = 30_000

/**
 * Starts the download of an ISO image that becomes guest tools once it is complete. It answers once the server behind
 * the link has said what it sends; a job goes on with it.
 */
export const downloadGuestToolsAction = serverAction({
  access: authorizeAdminChange,
  input: target.extend(downloadGuestToolsSchema.shape),
  run: async ({ hostId, poolUuid, ...download }, account) => {
    const pool = { hostId, poolUuid }
    const started = await jsonRequest(
      `${poolPath(pool)}/guest-tools/download`,
      'POST',
      download,
      guestToolsDownloadSchema,
      { timeoutMs: downloadAnswerTimeoutMs, ...scoped(account.caller) }
    )
    recordInventoryChange(account, 'volume.guest_tools_download', volumeRef(pool, started.volume), {
      poolUuid,
      url: download.url
    })
    return started
  },
  failure: 'Could not download the guest tools.'
})
