import 'server-only'
import { parseActionInput } from '@/server/actions/validated-action'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import { readContainerLogTail, readContainerLogWindow } from '@/shared/model/platform/container-log-tail'
import { containerLogsInput, platformResourceTarget } from './action-input'
import { orchestratorPlatformClient } from './client'
import { askDockerHost } from './docker-hosts'
import type { DockerResourceRef } from '@/shared/contracts/platform'

type LiveReadOptions = { response?: 'api'; signal?: AbortSignal }

/** Reads a container's current resource usage for an administrator. */
export const readPlatformContainerStats = async (
  container: DockerResourceRef,
  { response, signal }: LiveReadOptions = {}
) => {
  const { hostId, id } = parseActionInput(platformResourceTarget, container)
  await requireActingAdmin(response)
  return askDockerHost(hostId, () => orchestratorPlatformClient.getPlatformContainerStats(hostId, id, signal))
}

/** Reads what runs inside a container for an administrator. */
export const readPlatformContainerProcesses = async (
  container: DockerResourceRef,
  { response, signal }: LiveReadOptions = {}
) => {
  const { hostId, id } = parseActionInput(platformResourceTarget, container)
  await requireActingAdmin(response)
  return askDockerHost(hostId, () => orchestratorPlatformClient.getPlatformContainerProcesses(hostId, id, signal))
}

/** Reads a container's newest log lines for an administrator. */
export const readPlatformContainerLogs = async (
  input: DockerResourceRef & { tail: number; sinceSeconds: number | null },
  { response, signal }: LiveReadOptions = {}
) => {
  const { hostId, id, tail, sinceSeconds } = parseActionInput(containerLogsInput, input)
  await requireActingAdmin(response)
  return askDockerHost(hostId, () =>
    orchestratorPlatformClient.getPlatformContainerLogs(
      hostId,
      id,
      readContainerLogTail(tail),
      readContainerLogWindow(sinceSeconds),
      signal
    )
  )
}
