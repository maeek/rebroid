import { metricSettingsStateSchema, updateMetricSettingsSchema } from '@rebroid/core/contracts/metrics'
import 'server-only'
import { auditActorLabel } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import { PublicActionError } from '@/server/errors/public-action-error'
import { request } from '@/server/orchestrator/request'

const path = '/platform/metric-settings'

export const readMetricSettings = async () => {
  await requireActingAdmin('api')
  return request(path, undefined, metricSettingsStateSchema)
}

export const saveMetricSettings = async (input: unknown) => {
  const admin = await requireActingAdmin('api')
  const parsed = updateMetricSettingsSchema.safeParse(input)
  if (!parsed.success)
    throw new PublicActionError('Check how often to measure and for how long to keep it.', {
      code: 'validation',
      status: 400
    })
  const result = await request(path, { method: 'PUT', body: JSON.stringify(parsed.data) }, metricSettingsStateSchema)
  recordAuditEvent({
    actorUserId: admin.id,
    actorLabel: auditActorLabel(admin),
    category: 'settings',
    action: 'settings.metrics.update',
    resourceType: 'metric_settings',
    details: parsed.data
  })
  return result
}
