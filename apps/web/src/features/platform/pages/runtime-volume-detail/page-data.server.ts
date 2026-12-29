import { readPlatformVolumeDetails } from '@/server/orchestrator/platform/volume-reads'
import { streamed } from '@/server/streamed'
import { readDockerHostName } from '../docker-host-name.server'
import type { DockerResourceRef } from '@/shared/contracts/platform'

export const loadRuntimeVolumeDetailPageData = async (volume: DockerResourceRef) => {
  const [details, hostName] = await Promise.all([
    readPlatformVolumeDetails(volume),
    streamed(readDockerHostName(volume.hostId))
  ])
  return { details: { ...details, hostId: volume.hostId }, hostName }
}
