import 'server-only'
import { parseActionInput } from '@/server/actions/validated-action'
import { requireAdmin } from '@/server/auth/authorization'
import { isLocalDockerHost } from '@/shared/model/platform/docker-host'
import { platformResourceTarget, resourceOnHost, volumesGridQuery, type PlatformResourceInput } from './action-input'
import { orchestratorPlatformClient } from './client'
import { readApplicationNames, withApplicationNames } from './container-application-names'
import { readDockerHosts } from './docker-hosts'
import { platformVolumesGridResult } from './platform-grid-utils'
import type {
  PlatformVolume,
  PlatformVolumeDetails,
  PlatformVolumesGridQuery,
  PlatformVolumesGridResult
} from '@/shared/contracts/platform'

/** Names the devices of the volumes on Rebroid's own host. No other host holds one. */
const readHostVolumes = async (hostId: string, signal?: AbortSignal): Promise<PlatformVolume[]> => {
  if (!isLocalDockerHost(hostId)) return orchestratorPlatformClient.listPlatformVolumes(hostId, signal)
  // Device names come from a second orchestrator request; read both at once instead of one after the other.
  const [volumes, names] = await Promise.all([
    orchestratorPlatformClient.listPlatformVolumes(hostId, signal),
    readApplicationNames()
  ])
  return withApplicationNames(volumes, names)
}

/** Lists Docker volumes with their last measured sizes for an administrator. Never measures. */
export const readPlatformVolumesGrid = async (
  requestedQuery: PlatformVolumesGridQuery = {},
  { response, signal }: { response?: 'api'; signal?: AbortSignal } = {}
): Promise<PlatformVolumesGridResult> => {
  const query = parseActionInput(volumesGridQuery, requestedQuery)
  await requireAdmin(response)
  const { rows, ...hosts } = await readDockerHosts(readHostVolumes, signal)
  return { ...platformVolumesGridResult(rows, query), ...hosts }
}

/** One volume with its inspect output and the containers that mount it, named after their devices. */
export const readPlatformVolumeDetails = async (target: PlatformResourceInput): Promise<PlatformVolumeDetails> => {
  const { hostId, id } = parseActionInput(platformResourceTarget, resourceOnHost(target))
  await requireAdmin()
  if (!isLocalDockerHost(hostId)) return orchestratorPlatformClient.getPlatformVolume(hostId, id)
  const [details, names] = await Promise.all([
    orchestratorPlatformClient.getPlatformVolume(hostId, id),
    readApplicationNames()
  ])
  const [volume] = withApplicationNames([details.volume], names)
  return {
    ...details,
    volume,
    relatedContainers: withApplicationNames(details.relatedContainers, names)
  }
}
