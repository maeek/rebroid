import 'server-only'
import { parseActionInput } from '@/server/actions/validated-action'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import { isLocalDockerHost } from '@/shared/model/platform/docker-host'
import { platformResourceTarget } from './action-input'
import { orchestratorPlatformClient } from './client'
import { readApplicationNames, withApplicationNames } from './container-application-names'
import type { DockerResourceRef, PlatformVolumeDetails } from '@/shared/contracts/platform'

/** One volume with its inspect output and the containers that mount it, named after their devices. */
export const readPlatformVolumeDetails = async (target: DockerResourceRef): Promise<PlatformVolumeDetails> => {
  const { hostId, id } = parseActionInput(platformResourceTarget, target)
  await requireActingAdmin()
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
