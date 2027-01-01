import { storageStateSchema, updateStorageSettingsSchema } from '@rebroid/core/contracts/storage'
import 'server-only'
import { auditActorLabel } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import { PublicActionError } from '@/server/errors/public-action-error'
import { request } from '@/server/orchestrator/request'

const path = '/platform/storage'

export const readStorage = async () => {
  await requireActingAdmin('api')
  return request(path, undefined, storageStateSchema)
}

export const saveStorageSettings = async (input: unknown) => {
  const admin = await requireActingAdmin('api')
  const parsed = updateStorageSettingsSchema.safeParse(input)
  if (!parsed.success)
    throw new PublicActionError('Check how much space to keep free.', { code: 'validation', status: 400 })
  const result = await request(path, { method: 'PUT', body: JSON.stringify(parsed.data) }, storageStateSchema)
  recordAuditEvent({
    actorUserId: admin.id,
    actorLabel: auditActorLabel(admin),
    category: 'settings',
    action: 'settings.storage.update',
    resourceType: 'storage_settings',
    details: parsed.data
  })
  return result
}
