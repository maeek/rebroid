import { remoteDesktopSettingsSchema, updateRemoteDesktopSettingsSchema } from '@rebroid/core/contracts/remote-desktops'
import 'server-only'
import { auditActorLabel } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import { PublicActionError } from '@/server/errors/public-action-error'
import { requireFeature } from '@/server/orchestrator/features'
import { request } from '@/server/orchestrator/request'

const path = '/platform/remote-desktop-settings'

export const readRemoteDesktopSettings = async () => {
  await requireActingAdmin('api')
  return request(path, undefined, remoteDesktopSettingsSchema)
}

export const saveRemoteDesktopSettings = async (input: unknown) => {
  const admin = await requireActingAdmin('api')
  await requireFeature('feature.remote-desktops', 'api')
  const parsed = updateRemoteDesktopSettingsSchema.safeParse(input)
  if (!parsed.success) throw new PublicActionError('Enter a port from 1 to 65535.', { code: 'validation', status: 400 })
  const result = await request(path, { method: 'PUT', body: JSON.stringify(parsed.data) }, remoteDesktopSettingsSchema)
  recordAuditEvent({
    actorUserId: admin.id,
    actorLabel: auditActorLabel(admin),
    category: 'settings',
    action: 'settings.remote_desktops.update',
    resourceType: 'remote_desktop_settings',
    details: parsed.data
  })
  return result
}
