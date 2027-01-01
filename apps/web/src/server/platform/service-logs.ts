import { serviceLogsQuerySchema, serviceLogsSchema } from '@rebroid/core/contracts/logging'
import 'server-only'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import { PublicActionError } from '@/server/errors/public-action-error'
import { request } from '@/server/orchestrator/request'

/** As the page sends it, with null for no time window. */
const serviceLogsQuery = serviceLogsQuerySchema
  .required()
  .extend({ sinceSeconds: serviceLogsQuerySchema.shape.sinceSeconds.unwrap().nullable() })

/** The newest lines of Rebroid's service containers, for an administrator. */
export const readServiceLogs = async (input: unknown, signal?: AbortSignal) => {
  const parsed = serviceLogsQuery.safeParse(input)
  if (!parsed.success)
    throw new PublicActionError('Choose a line count and time window.', { code: 'validation', status: 400 })
  await requireActingAdmin('api')
  const query = new URLSearchParams({ tail: String(parsed.data.tail) })
  if (parsed.data.sinceSeconds !== null) query.set('sinceSeconds', String(parsed.data.sinceSeconds))
  return request(`/platform/logging/entries?${query.toString()}`, { signal }, serviceLogsSchema)
}
