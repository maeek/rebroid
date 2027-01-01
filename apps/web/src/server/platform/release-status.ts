import { releaseCheckSchema } from '@rebroid/core/contracts/release-check'
import 'server-only'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import { PublicActionError } from '@/server/errors/public-action-error'
import { request } from '@/server/orchestrator/request'
import { orchestratorScheduledTasksClient } from '@/server/orchestrator/scheduled-tasks/client'
import type { ReleaseStatus } from '@/shared/contracts/release-status'

const path = '/platform/release-check'

/** The maintenance task that looks for a newer release. Turning it off turns the check off. */
const readAutomaticCheck = async (): Promise<ReleaseStatus['automatic']> => {
  const task = (await orchestratorScheduledTasksClient.list()).find(
    ({ predefinedKey }) => predefinedKey === 'check-rebroid-release'
  )
  if (!task) throw new PublicActionError('Automatic checks are unavailable.', { code: 'not_found', status: 404 })
  return { taskId: task.id, enabled: task.enabled, nextRunAt: task.nextRunAt }
}

const statusFrom = async (method: 'GET' | 'POST'): Promise<ReleaseStatus> => {
  await requireActingAdmin('api')
  const [release, automatic] = await Promise.all([request(path, { method }, releaseCheckSchema), readAutomaticCheck()])
  return { ...release, automatic }
}

/** What the last check found. It asks nobody outside Rebroid. */
export const readReleaseStatus = () => statusFrom('GET')

/** Asks GitHub now, also while automatic checks are off. */
export const checkRelease = () => statusFrom('POST')
