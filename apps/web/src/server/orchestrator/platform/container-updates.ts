import 'server-only'
import { z } from 'zod'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import { PublicActionError } from '@/server/errors/public-action-error'
import { parseRouteInput } from '@/server/http/route-input'
import { orchestratorScheduledTasksClient } from '../scheduled-tasks/client'
import { dockerHostId } from './action-input'
import { orchestratorPlatformClient } from './client'
import { askDockerHost, checkEveryDockerHost } from './docker-hosts'
import type { PlatformContainerUpdate, PlatformUpdateCheck } from '@/shared/contracts/platform'
import type { ScheduledTask } from '@/shared/contracts/scheduled-task'

/** Asks the registries about every connected host, and adds up what they said. */
const checkEveryHost = async (
  check: (hostId: string, adminId: string) => Promise<Omit<PlatformUpdateCheck, 'unavailableHosts'>>
): Promise<PlatformUpdateCheck> => {
  const { id } = await requireActingAdmin('api')
  const { answers, unavailableHosts } = await checkEveryDockerHost(hostId => check(hostId, id))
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
  checkEveryHost((hostId, adminId) => orchestratorPlatformClient.checkContainerUpdates(hostId, adminId, signal))

/** Looks for newer versions of all images. */
export const checkImageUpdates = (signal?: AbortSignal) =>
  checkEveryHost((hostId, adminId) => orchestratorPlatformClient.checkImageUpdates(hostId, adminId, signal))

/** The maintenance task that looks for newer versions of all images by itself. */
export const readAutomaticUpdateCheck = async (): Promise<ScheduledTask> => {
  await requireActingAdmin('api')
  const task = (await orchestratorScheduledTasksClient.list()).find(
    ({ predefinedKey }) => predefinedKey === 'check-image-updates'
  )
  if (!task) throw new PublicActionError('Automatic checks are unavailable.', { code: 'not_found', status: 404 })
  return task
}

const updateInput = z.object({ hostId: dockerHostId, jobId: z.uuid() })

export const readContainerUpdate = async (
  requested: { hostId: string; jobId: string },
  signal?: AbortSignal
): Promise<PlatformContainerUpdate> => {
  await requireActingAdmin('api')
  const { hostId, jobId } = parseRouteInput(updateInput, requested)
  return askDockerHost(hostId, () => orchestratorPlatformClient.getContainerUpdate(hostId, jobId, signal))
}
