import 'server-only'
import { z } from 'zod'
import { requireAdmin } from '@/server/auth/authorization'
import { parseRouteInput } from '@/server/http/route-input'
import { dockerHostId } from './action-input'
import { orchestratorPlatformClient } from './client'
import { askDockerHost, checkEveryDockerHost } from './docker-hosts'
import type { PlatformContainerUpdate, PlatformUpdateCheck } from '@/shared/contracts/platform'

/** Asks the registries about every connected host, and adds up what they said. */
const checkEveryHost = async (
  check: (hostId: string) => Promise<Omit<PlatformUpdateCheck, 'unavailableHosts'>>
): Promise<PlatformUpdateCheck> => {
  await requireAdmin('api')
  const { answers, unavailableHosts } = await checkEveryDockerHost(check)
  const total = (field: 'checked' | 'available' | 'failed' | 'notReached') =>
    answers.reduce((sum, answer) => sum + answer[field], 0)
  return {
    checked: total('checked'),
    available: total('available'),
    failed: total('failed'),
    notReached: total('notReached'),
    unavailableHosts
  }
}

/** Looks for newer images of the containers. */
export const checkContainerUpdates = (signal?: AbortSignal) =>
  checkEveryHost(hostId => orchestratorPlatformClient.checkContainerUpdates(hostId, signal))

/** Looks for newer versions of all images. */
export const checkImageUpdates = (signal?: AbortSignal) =>
  checkEveryHost(hostId => orchestratorPlatformClient.checkImageUpdates(hostId, signal))

const updateInput = z.object({ hostId: dockerHostId, jobId: z.uuid() })

export const readContainerUpdate = async (
  requested: { hostId: string; jobId: string },
  signal?: AbortSignal
): Promise<PlatformContainerUpdate> => {
  await requireAdmin('api')
  const { hostId, jobId } = parseRouteInput(updateInput, requested)
  return askDockerHost(hostId, () => orchestratorPlatformClient.getContainerUpdate(hostId, jobId, signal))
}
