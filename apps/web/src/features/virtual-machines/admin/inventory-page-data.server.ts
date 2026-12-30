import { notFound, unstable_rethrow } from 'next/navigation'
import { requireAdmin } from '@/server/auth/authorization'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import {
  readHosts,
  readNetworks,
  readStoragePools,
  readVolumes,
  readVolumeUsers
} from '@/server/orchestrator/virtual-machines/reads'
import { streamed } from '@/server/streamed'
import type { HostRead } from './inventory-model'
import type { VolumeUsers } from './volume-actions'
import type { HostReadStatus } from '@/shared/contracts/virtual-machines'
import type { PageRead } from '@/shared/model/streamed'

/** One read per enabled host. A host that fails keeps its place, with no list, so the page can say so. */
const readEachHost = async <List extends { host: HostReadStatus }>(
  read: (hostId: string) => Promise<List>
): Promise<PageRead<HostRead<List>[]>> => {
  const hosts = await readOrchestratorPage(readHosts)
  if (!hosts.ok) return hosts
  const data = await Promise.all(
    hosts.data
      .filter(host => host.state.state !== 'disabled')
      .map(async host => ({
        hostId: host.id,
        name: host.name,
        list: await read(host.id).catch(error => {
          unstable_rethrow(error)
          return null
        })
      }))
  )
  return { ok: true, data }
}

export const loadNetworksPageData = async () => {
  await requireAdmin()
  return streamed(readEachHost(readNetworks))
}

export const loadStoragePoolsPageData = async () => {
  await requireAdmin()
  return streamed(readEachHost(readStoragePools))
}

/** libvirt lists the volumes of a running pool only. The page of another pool shows without them. */
const readKnownVolumes = (hostId: string, poolUuid: string) =>
  readOrchestratorPage(
    async () => {
      try {
        const { volumes, guestTools } = await readVolumes(hostId, poolUuid)
        return volumes.map(volume => ({ ...volume, isGuestTools: guestTools.includes(volume.name) }))
      } catch (error) {
        if (error instanceof OrchestratorRequestError && error.details?.code === 'invalid_state') return null
        throw error
      }
    },
    // A pool removed meanwhile, which the page finds out when it is read again.
    { allowMissing: true }
  )

/**
 * A pool with its host, and its volumes with the machines that use them as soon as they are there. An unknown host or
 * pool is a 404; an unreachable host has no pool to show.
 */
export const loadVolumesPageData = async (hostId: string, poolUuid: string) => {
  await requireAdmin()
  const result = await readOrchestratorPage(() => readStoragePools(hostId), { allowMissing: true })
  if (!result.ok && result.failure.kind === 'missing') notFound()
  if (!result.ok) return { requestId: result.failure.requestId }
  const { host, pools } = result.data
  const pool = pools.find(candidate => candidate.uuid === poolUuid) ?? null
  if (!pool) {
    if (host.available && !host.stale) notFound()
    return { host, pool }
  }
  const volumesRead = readKnownVolumes(hostId, poolUuid)
  const usersRead = volumesRead.then(volumes =>
    volumes.ok && volumes.data ? readVolumeUsers(hostId, pool).catch(() => ({})) : {}
  )
  const [volumes, users] = await Promise.all([streamed(volumesRead), streamed<VolumeUsers>(usersRead)])
  return { host, pool, parts: { volumes, users } }
}
