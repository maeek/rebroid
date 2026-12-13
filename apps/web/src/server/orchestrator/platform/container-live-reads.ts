import 'server-only'
import { parseActionInput } from '@/server/actions/validated-action'
import { requireAdmin } from '@/server/auth/authorization'
import { readContainerLogTail, readContainerLogWindow } from '@/shared/model/platform/container-log-tail'
import { containerLogsInput, platformResourceTarget } from './action-input'
import { orchestratorPlatformClient } from './client'

type LiveReadOptions = { response?: 'api'; signal?: AbortSignal }

/** Reads a container's current resource usage for an administrator. */
export const readPlatformContainerStats = async (containerId: string, { response, signal }: LiveReadOptions = {}) => {
  const { id } = parseActionInput(platformResourceTarget, { id: containerId })
  await requireAdmin(response)
  return orchestratorPlatformClient.getPlatformContainerStats(id, signal)
}

/** Reads a container's newest log lines for an administrator. */
export const readPlatformContainerLogs = async (
  input: { id: string; tail: number; sinceSeconds: number | null },
  { response, signal }: LiveReadOptions = {}
) => {
  const { id, tail, sinceSeconds } = parseActionInput(containerLogsInput, input)
  await requireAdmin(response)
  return orchestratorPlatformClient.getPlatformContainerLogs(
    id,
    readContainerLogTail(tail),
    readContainerLogWindow(sinceSeconds),
    signal
  )
}
