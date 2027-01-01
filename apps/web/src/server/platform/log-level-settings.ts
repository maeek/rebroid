import { logLevelSettingsSchema, updateLogLevelsSchema } from '@rebroid/core/contracts/logging'
import 'server-only'
import { auditActorLabel } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import { PublicActionError } from '@/server/errors/public-action-error'
import { setLogLevel } from '@/server/observability/logger'
import { request } from '@/server/orchestrator/request'
import { webLogLevel } from '@/shared/contracts/log-level'

const path = '/platform/logging'

export const readLogLevelSettings = async () => {
  await requireActingAdmin('api')
  return request(path, undefined, logLevelSettingsSchema)
}

export const saveLogLevels = async (input: unknown) => {
  const admin = await requireActingAdmin('api')
  const parsed = updateLogLevelsSchema.safeParse(input)
  if (!parsed.success)
    throw new PublicActionError('Choose a log level for each service.', { code: 'validation', status: 400 })
  const result = await request(path, { method: 'PUT', body: JSON.stringify(parsed.data) }, logLevelSettingsSchema)
  setLogLevel(webLogLevel(result))
  recordAuditEvent({
    actorUserId: admin.id,
    actorLabel: auditActorLabel(admin),
    category: 'settings',
    action: 'settings.log_level.update',
    resourceType: 'log_level',
    details: { levels: Object.fromEntries(parsed.data.services.map(({ service, level }) => [service, level])) }
  })
  return result
}
