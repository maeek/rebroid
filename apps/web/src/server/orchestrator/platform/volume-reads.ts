import 'server-only'
import { parseActionInput } from '@/server/actions/validated-action'
import { requireAdmin } from '@/server/auth/authorization'
import { volumesGridQuery } from './action-input'
import { orchestratorPlatformClient } from './client'
import { readApplicationNames, withApplicationNames } from './container-application-names'
import { platformVolumesGridResult } from './platform-grid-utils'
import type { PlatformVolumesGridQuery, PlatformVolumesGridResult } from '@/shared/contracts/platform'

/** Lists Docker volumes with their cached size estimates for an administrator. Never waits for a measurement. */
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
