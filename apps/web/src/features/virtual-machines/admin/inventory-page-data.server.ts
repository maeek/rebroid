import { notFound, unstable_rethrow } from 'next/navigation'
import { requireAdmin } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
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

/** A pool's volumes with the pool itself. An unknown host or pool is a 404; an unreachable host has no pool to show. */
export const loadVolumesPageData = async (hostId: string, poolUuid: string) => {
  await requireAdmin()
  const result = await readOrchestratorPage(
    async () => {
      const [volumes, pools] = await Promise.all([readVolumes(hostId, poolUuid), readStoragePools(hostId)])
      const pool = pools.pools.find(candidate => candidate.uuid === poolUuid) ?? null
      const users = pool ? await readVolumeUsers(hostId, pool).catch(() => ({})) : {}
      return { volumes, pool, hostName: pools.host.name, users }
    },
    { allowMissing: true }
  ).catch(error => {
    unstable_rethrow(error)
    if (error instanceof PublicActionError && (error.status === 400 || error.status === 404)) return null
    throw error
  })
  if (result === null || (!result.ok && result.failure.kind === 'missing')) notFound()
  if (!result.ok) return { requestId: result.failure.requestId }
  const { volumes, pool, hostName, users } = result.data
  if (!pool && volumes.host.available && !volumes.host.stale) notFound()
  return { hostName, pool, volumes, users }
}
