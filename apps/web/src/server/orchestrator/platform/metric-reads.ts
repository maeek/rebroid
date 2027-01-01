import { metricRangeQuerySchema } from '@rebroid/core/contracts/metrics'
import 'server-only'
import { z } from 'zod'
import { parseActionInput } from '@/server/actions/validated-action'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import { dockerHostId, platformResourceTarget } from './action-input'
import { orchestratorPlatformClient } from './client'
import { askDockerHost } from './docker-hosts'
import type { DockerResourceRef } from '@/shared/contracts/platform'

type ReadOptions = { response?: 'api'; signal?: AbortSignal }

// The host Rebroid runs on has the same id here as on the Docker pages.
const hostMetricsInput = z.object({ hostId: dockerHostId, ...metricRangeQuerySchema.shape })
const containerMetricsInput = platformResourceTarget.extend(metricRangeQuerySchema.shape)

/** Reads what a host uses and used, for an administrator. It needs neither Docker nor virtual machines. */
export const readHostMetrics = async (
  input: { hostId: string; range?: string },
  { response, signal }: ReadOptions = {}
) => {
  const { hostId, range } = parseActionInput(hostMetricsInput, input)
  await requireActingAdmin(response)
  return orchestratorPlatformClient.getHostMetrics(hostId, range, signal)
}

/** Reads what a container used, for an administrator. */
export const readContainerMetrics = async (
  input: DockerResourceRef & { range?: string },
  { response, signal }: ReadOptions = {}
) => {
  const { hostId, id, range } = parseActionInput(containerMetricsInput, input)
  await requireActingAdmin(response)
  return askDockerHost(hostId, () => orchestratorPlatformClient.getContainerMetrics(hostId, id, range, signal))
}
