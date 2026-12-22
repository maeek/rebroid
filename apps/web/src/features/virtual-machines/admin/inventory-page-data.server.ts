import { notFound, unstable_rethrow } from 'next/navigation'
import { requireAdmin } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import {
  readHosts,
  readNetworks,
  readStoragePools,
  readVolumes,
  readVolumeUsers
} from '@/server/orchestrator/virtual-machines/reads'
import type { HostRead } from './inventory-model'
import type { HostReadStatus } from '@/shared/contracts/virtual-machines'

/** One read per enabled host. A host that fails keeps its place, with no list, so the page can say so. */
const readEachHost = async <List extends { host: HostReadStatus }>(read: (hostId: string) => Promise<List>) => {
  await requireAdmin()
  const hosts = await readOrchestratorPage(readHosts)
  if (!hosts.ok) return { requestId: hosts.failure.requestId }
  const reads: HostRead<List>[] = await Promise.all(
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
  return { reads }
}

export const loadNetworksPageData = () => readEachHost(readNetworks)
export const loadStoragePoolsPageData = () => readEachHost(readStoragePools)

/** libvirt lists the volumes of a running pool only. The page of another pool shows without them. */
const readKnownVolumes = async (hostId: string, poolUuid: string) => {
  try {
    return (await readVolumes(hostId, poolUuid)).volumes
  } catch (error) {
    if (error instanceof OrchestratorRequestError && error.details?.code === 'invalid_state') return null
    throw error
  }
}

/** A pool's volumes with the pool itself. An unknown host or pool is a 404; an unreachable host has no pool to show. */
export const loadVolumesPageData = async (hostId: string, poolUuid: string) => {
  await requireAdmin()
  const result = await readOrchestratorPage(
    async () => {
      const [volumes, pools] = await Promise.all([readKnownVolumes(hostId, poolUuid), readStoragePools(hostId)])
      const pool = pools.pools.find(candidate => candidate.uuid === poolUuid) ?? null
      const users = pool && volumes ? await readVolumeUsers(hostId, pool).catch(() => ({})) : {}
      return { host: pools.host, volumes, pool, users }
    },
    { allowMissing: true }
  ).catch(error => {
    unstable_rethrow(error)
    if (error instanceof PublicActionError && (error.status === 400 || error.status === 404)) return null
    throw error
  })
  if (result === null || (!result.ok && result.failure.kind === 'missing')) notFound()
  if (!result.ok) return { requestId: result.failure.requestId }
  const { host, volumes, pool, users } = result.data
  if (!pool && host.available && !host.stale) notFound()
  return { hostName: host.name, pool, volumes: { host, volumes }, users }
}
