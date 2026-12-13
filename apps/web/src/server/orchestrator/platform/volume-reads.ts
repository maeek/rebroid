import 'server-only'
import { parseActionInput } from '@/server/actions/validated-action'
import { requireAdmin } from '@/server/auth/authorization'
import { volumesGridQuery } from './action-input'
import { orchestratorPlatformClient } from './client'
import { resolveContainerApplicationNames } from './container-application-names'
import { platformVolumesGridResult } from './platform-grid-utils'
import type { PlatformVolumesGridQuery, PlatformVolumesGridResult } from '@/shared/contracts/platform'

/** Lists Docker volumes with their cached size estimates for an administrator. Never waits for a measurement. */
export const readPlatformVolumesGrid = async (
  requestedQuery: PlatformVolumesGridQuery = {},
  { response, signal }: { response?: 'api'; signal?: AbortSignal } = {}
): Promise<PlatformVolumesGridResult> => {
  const query = parseActionInput(volumesGridQuery, requestedQuery)
  await requireAdmin(response)
  const volumes = await resolveContainerApplicationNames(await orchestratorPlatformClient.listPlatformVolumes(signal))
  return platformVolumesGridResult(volumes, query)
}
