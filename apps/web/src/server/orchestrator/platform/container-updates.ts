import 'server-only'
import { z } from 'zod'
import { requireAdmin } from '@/server/auth/authorization'
import { parseRouteInput } from '@/server/http/route-input'
import { dockerHostId } from './action-input'
import { orchestratorPlatformClient } from './client'
import { askDockerHost, checkEveryDockerHost } from './docker-hosts'
import type { PlatformContainerUpdate, PlatformUpdateCheck } from '@/shared/contracts/platform'

/** Asks the registries about the images of every connected host. */
export const checkContainerUpdates = async (signal?: AbortSignal): Promise<PlatformUpdateCheck> => {
  await requireAdmin('api')
  const { answers, unavailableHosts } = await checkEveryDockerHost(hostId =>
    orchestratorPlatformClient.checkContainerUpdates(hostId, signal)
  )
  const total = (field: 'checked' | 'available' | 'failed') => answers.reduce((sum, answer) => sum + answer[field], 0)
  return { checked: total('checked'), available: total('available'), failed: total('failed'), unavailableHosts }
}

const updateInput = z.object({ hostId: dockerHostId, jobId: z.uuid() })

export const readContainerUpdate = async (
  requested: { hostId: string; jobId: string },
  signal?: AbortSignal
): Promise<PlatformContainerUpdate> => {
  await requireAdmin('api')
  const { hostId, jobId } = parseRouteInput(updateInput, requested)
  return askDockerHost(hostId, () => orchestratorPlatformClient.getContainerUpdate(hostId, jobId, signal))
}
