import 'server-only'
import { parseActionInput } from '@/server/actions/validated-action'
import { requireAdmin } from '@/server/auth/authorization'
import { platformResourceTarget, volumesGridQuery } from './action-input'
import { orchestratorPlatformClient } from './client'
import { readApplicationNames, withApplicationNames } from './container-application-names'
import { platformVolumesGridResult } from './platform-grid-utils'
import type {
  PlatformVolumeDetails,
  PlatformVolumesGridQuery,
  PlatformVolumesGridResult
} from '@/shared/contracts/platform'

/** Lists Docker volumes with their last measured sizes for an administrator. Never measures. */
export const readPlatformVolumesGrid = async (
  requestedQuery: PlatformVolumesGridQuery = {},
  { response, signal }: { response?: 'api'; signal?: AbortSignal } = {}
): Promise<PlatformVolumesGridResult> => {
  const query = parseActionInput(volumesGridQuery, requestedQuery)
  await requireAdmin(response)
  // Device names come from a second orchestrator request; read both at once instead of one after the other.
  const [volumes, names] = await Promise.all([
    orchestratorPlatformClient.listPlatformVolumes(signal),
    readApplicationNames()
  ])
  return platformVolumesGridResult(withApplicationNames(volumes, names), query)
}

/** One volume with its inspect output and the containers that mount it, named after their devices. */
export const readPlatformVolumeDetails = async (volumeName: string): Promise<PlatformVolumeDetails> => {
  const { id } = parseActionInput(platformResourceTarget, { id: volumeName })
  await requireAdmin()
  const [details, names] = await Promise.all([orchestratorPlatformClient.getPlatformVolume(id), readApplicationNames()])
  const [volume] = withApplicationNames([details.volume], names)
  return {
    ...details,
    volume,
    relatedContainers: withApplicationNames(details.relatedContainers, names)
  }
}
