import 'server-only'
import { auditActorLabel } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'
import { requireAdmin } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'
import { setLogLevel } from '@/server/observability/logger'
import { request } from '@/server/orchestrator/request'
import { logLevelSettingsSchema, updateLogLevelSchema } from '@/shared/contracts/log-level'

const path = '/platform/logging'

export const readLogLevelSettings = async () => {
  await requireAdmin('api')
  return request(path, undefined, logLevelSettingsSchema)
}

export const saveLogLevel = async (input: unknown) => {
  const admin = await requireAdmin('api')
  const parsed = updateLogLevelSchema.safeParse(input)
  if (!parsed.success) throw new PublicActionError('Choose a log level.', { code: 'validation', status: 400 })
  const result = await request(path, { method: 'PUT', body: JSON.stringify(parsed.data) }, logLevelSettingsSchema)
  setLogLevel(result.level)
  recordAuditEvent({
    actorUserId: admin.id,
    actorLabel: auditActorLabel(admin),
    category: 'settings',
    action: 'settings.log_level.update',
    resourceType: 'log_level',
    details: { level: result.level }
  })
  return result
}
