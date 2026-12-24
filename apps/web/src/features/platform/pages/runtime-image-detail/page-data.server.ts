import { getPlatformImageAction } from '@/server/orchestrator/platform/image-actions'
import { readDockerHostName } from '../docker-host-name.server'
import type { DockerResourceRef } from '@/shared/contracts/platform'

export const loadRuntimeImageDetailPageData = async (image: DockerResourceRef) => {
  const [details, hostName] = await Promise.all([getPlatformImageAction(image), readDockerHostName(image.hostId)])
  return { details: { ...details, hostId: image.hostId }, hostName }
}
