import { serviceNames } from '@rebroid/core/capabilities/index'
import { engineUnavailableSchema } from '@rebroid/core/contracts/shared-answers'
import 'server-only'
import { z } from 'zod'
import { requireAdmin } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'
import { request } from '@/server/orchestrator/request'
import { contractObject } from '@/server/orchestrator/response-schema'
import { maxServiceLogTail } from '@/shared/model/platform/service-log-tail'
import type { ServiceLogEntry, ServiceLogs, ServiceLogSource } from '@/shared/contracts/service-logs'

const sourceSchema = contractObject<ServiceLogSource>()({
  component: z.enum(['rebroid', ...serviceNames]),
  containerId: z.string(),
  containerName: z.string(),
  state: z.string(),
  available: z.boolean()
})

const entrySchema = contractObject<ServiceLogEntry>()({
  containerId: z.string(),
  stream: z.enum(['stdout', 'stderr']),
  timestamp: z.string().nullable(),
  text: z.string()
})

const serviceLogsSchema = contractObject<ServiceLogs>()({
  unavailable: engineUnavailableSchema.optional(),
  collectedAt: z.string(),
  sources: z.array(sourceSchema),
  entries: z.array(entrySchema)
})

const serviceLogsQuery = z.object({
  tail: z.int().min(1).max(maxServiceLogTail),
  sinceSeconds: z
    .int()
    .min(1)
    .max(30 * 24 * 60 * 60)
    .nullable()
})

/** The newest lines of Rebroid's service containers, for an administrator. */
export const readServiceLogs = async (input: unknown, signal?: AbortSignal) => {
  const parsed = serviceLogsQuery.safeParse(input)
  if (!parsed.success)
    throw new PublicActionError('Choose a line count and time window.', { code: 'validation', status: 400 })
  await requireAdmin('api')
  const query = new URLSearchParams({ tail: String(parsed.data.tail) })
  if (parsed.data.sinceSeconds !== null) query.set('sinceSeconds', String(parsed.data.sinceSeconds))
  return request(`/platform/logging/entries?${query.toString()}`, { signal }, serviceLogsSchema)
}
