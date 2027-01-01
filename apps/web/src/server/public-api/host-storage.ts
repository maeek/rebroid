import {
  approveGuestToolsSchema,
  downloadGuestToolsSchema,
  guestToolsDownloadSchema
} from '@rebroid/core/virtual-machines/guest-tools'
import {
  createDiskVolumeSchema,
  createStoragePoolSchema,
  setStoragePoolAutostartSchema,
  storagePoolListSchema,
  storagePoolSchema,
  volumeSchema
} from '@rebroid/core/virtual-machines/storage'
import { z } from 'zod'
import { PublicActionError } from '@/server/errors/public-action-error'
import { parseRouteQuery } from '@/server/http/route-input'
import {
  activateStoragePoolsAction,
  approveGuestToolsAction,
  createDiskVolumeAction,
  createStoragePoolAction,
  deactivateStoragePoolsAction,
  downloadGuestToolsAction,
  removeStoragePoolAction,
  removeVolumesAction,
  setStoragePoolsAutostartAction
} from '@/server/orchestrator/virtual-machines/actions/storage-pool-actions'
import { readStoragePools, readVolumes, readVolumeUsers } from '@/server/orchestrator/virtual-machines/reads'
import { hasText, listPageOf, listPageQuery, pageOfList, searchFilter } from './list-page'
import { oneResult } from './one-result'
import { resource, type OperationContext } from './operation'
import { done, doneAfter, resultOf } from './virtual-machine-view'

const hosts = resource('hosts:read', 'hosts:write')
const poolPath = '/hosts/{hostId}/storage-pools/{poolUuid}'

const poolView = z.object(storagePoolSchema.shape)
const volumeView = z.object({
  ...volumeSchema.pick({ name: true, format: true, capacityBytes: true, allocationBytes: true }).shape,
  guestTools: z.boolean().describe('Whether it is approved as guest tools for the virtual machines of the host.'),
  usedBy: z.array(z.string()).describe('The libvirt names of the virtual machines that have it as a disk.')
})
const volumeQuery = listPageQuery.extend({
  search: searchFilter('Part of the name.')
})
// A volume made elsewhere can have a name that a path cannot hold.
const volumeName = z.string().min(1).max(255).describe('The name of the volume, as the list of volumes has it.')

const target = ({ params }: OperationContext) => ({ hostId: params.hostId, poolUuid: params.poolUuid })

const readPool = async (hostId: string, poolUuid: string) => {
  const pool = (await readStoragePools(hostId)).pools.find(({ uuid }) => uuid === poolUuid)
  if (!pool) throw new PublicActionError('Storage pool not found.', { code: 'not_found', status: 404 })
  return pool
}

export const hostStorageOperations = [
  hosts.get(
    '/hosts/{hostId}/storage-pools',
    'List the storage pools of a host',
    {
      assistant: {
        rule: 'host.read',
        name: 'storagePool.list',
        workflow: { lists: { pools: 'storage-pool' } },
        short: [
          'pools.uuid',
          'pools.name',
          'pools.state',
          'pools.type',
          'pools.availableBytes',
          'pools.capacityBytes',
          'pools.warning.message',
          'host.stale'
        ]
      },
      response: z.object(storagePoolListSchema.shape)
    },
    ({ params }) => readStoragePools(params.hostId)
  ),
  hosts.post(
    '/hosts/{hostId}/storage-pools',
    'Create a storage pool',
    {
      assistant: {
        rule: 'host.write',
        name: 'storagePool.create',
        workflow: {
          done: 'at-once',
          creates: { output: 'pool', undo: { uses: 'rebroid.storagePool.delete', field: 'pool', with: {} } }
        }
      },
      body: z.strictObject(createStoragePoolSchema.shape),
      response: poolView,
      status: 201
    },
    async ({ params }, pool) => (await resultOf(createStoragePoolAction({ hostId: params.hostId, pool }))).pool
  ),
  hosts.post(
    `${poolPath}/start`,
    'Start a storage pool',
    { assistant: { rule: 'host.write', name: 'storagePool.start' }, response: poolView },
    async ctx => (await resultOf(oneResult(activateStoragePoolsAction([target(ctx)])))).pool
  ),
  hosts.post(
    `${poolPath}/stop`,
    'Stop a storage pool',
    {
      assistant: { rule: 'host.write', name: 'storagePool.stop' },
      description: 'Its volumes stay. Virtual machines with disks in it do not start until it runs again.',
      response: poolView
    },
    async ctx => (await resultOf(oneResult(deactivateStoragePoolsAction([target(ctx)])))).pool
  ),
  hosts.patch(
    `${poolPath}/autostart`,
    'Set whether a storage pool starts with its host',
    {
      assistant: { rule: 'host.write', name: 'storagePool.setAutostart' },
      body: z.strictObject(setStoragePoolAutostartSchema.shape),
      response: poolView
    },
    async (ctx, { enabled }) => (await resultOf(oneResult(setStoragePoolsAutostartAction([target(ctx)], enabled)))).pool
  ),
  hosts.delete(
    poolPath,
    'Remove a storage pool',
    {
      assistant: { rule: 'host.remove', name: 'storagePool.delete', losesData: true },
      description: 'The pool has to be stopped. The files of its volumes stay on the host.',
      response: done
    },
    ctx => doneAfter(removeStoragePoolAction(target(ctx)))
  ),
  hosts.get(
    `${poolPath}/volumes`,
    'List the volumes of a storage pool',
    {
      assistant: {
        rule: 'host.read',
        name: 'storageVolume.list',
        workflow: { lists: { items: 'storage-volume' } },
        short: ['name', 'format', 'capacityBytes', 'allocationBytes', 'guestTools', 'usedBy']
      },
      query: volumeQuery,
      response: z.object({
        ...listPageOf(volumeView),
        refreshedAt: z.string().nullable().describe('When the volumes were read from the host.')
      })
    },
    async ({ params: { hostId, poolUuid }, url }) => {
      const { search, ...page } = parseRouteQuery(url, volumeQuery, 'Invalid volume filter.')
      const pool = await readPool(hostId, poolUuid)
      const [{ volumes, guestTools, refreshedAt }, users] = await Promise.all([
        readVolumes(hostId, poolUuid),
        readVolumeUsers(hostId, pool)
      ])
      const found = volumes
        .filter(({ name }) => hasText(search, name))
        .toSorted((left, right) => left.name.localeCompare(right.name))
        .map(volume => ({
          ...volume,
          guestTools: guestTools.includes(volume.name),
          usedBy: users[volume.name] ?? []
        }))
      return { ...pageOfList(found, page), refreshedAt }
    }
  ),
  hosts.post(
    `${poolPath}/volumes`,
    'Create an empty disk in a storage pool',
    {
      assistant: {
        rule: 'host.write',
        name: 'storageVolume.create',
        workflow: {
          done: 'at-once',
          creates: { output: 'volume', undo: { uses: 'rebroid.storageVolume.delete', field: 'volume', with: {} } }
        }
      },
      body: z.strictObject(createDiskVolumeSchema.shape),
      response: z.object({ name: z.string() }),
      status: 201
    },
    async (ctx, { name, sizeGiB }) => {
      await resultOf(createDiskVolumeAction({ ...target(ctx), name, sizeGiB }))
      return { name }
    }
  ),
  hosts.post(
    `${poolPath}/volumes/delete`,
    'Delete a volume of a storage pool and its data',
    {
      assistant: { rule: 'host.remove', name: 'storageVolume.delete', losesData: true },
      body: z.strictObject({ name: volumeName }),
      response: done
    },
    ({ params }, { name }) => doneAfter(oneResult(removeVolumesAction(params.hostId, params.poolUuid, [name])))
  ),
  hosts.post(
    `${poolPath}/volumes/guest-tools`,
    'Approve an ISO image as guest tools, or take that back',
    {
      assistant: { rule: 'host.write', name: 'guestTools.approve' },
      description: 'Everyone who can see a virtual machine of the host can put an approved image in its CD drive.',
      body: z.strictObject({ name: volumeName, ...approveGuestToolsSchema.shape }),
      response: done
    },
    (ctx, { name, approved }) => doneAfter(approveGuestToolsAction({ ...target(ctx), volumeName: name, approved }))
  ),
  hosts.post(
    `${poolPath}/guest-tools`,
    'Download an ISO image as guest tools',
    {
      assistant: { rule: 'host.write', name: 'guestTools.download', workflow: { done: 'at-once' } },
      description: 'A job goes on with the download. The image is approved as guest tools once it is complete.',
      body: z.strictObject(downloadGuestToolsSchema.shape),
      response: z.object(guestToolsDownloadSchema.shape),
      status: 202
    },
    (ctx, body) => resultOf(downloadGuestToolsAction({ ...target(ctx), ...body }))
  )
]
