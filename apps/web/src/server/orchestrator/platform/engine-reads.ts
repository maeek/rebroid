import 'server-only'
import { parseActionInput } from '@/server/actions/validated-action'
import { requireAdmin } from '@/server/auth/authorization'
import { dockerHostId } from './action-input'
import { orchestratorPlatformClient } from './client'
import { askDockerHost } from './docker-hosts'
import type { DockerEngine } from '@/shared/contracts/platform'

/** Reads how the container engine of a host is set up, for an administrator. */
export const readDockerEngine = async (
  host: string,
  { response, signal }: { response?: 'api'; signal?: AbortSignal } = {}
): Promise<DockerEngine> => {
  const hostId = parseActionInput(dockerHostId, host)
  await requireAdmin(response)
  return askDockerHost(hostId, () => orchestratorPlatformClient.getDockerEngine(hostId, signal))
}
