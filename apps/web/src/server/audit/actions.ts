'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { actionInt, parseActionInput } from '@/server/actions/validated-action'
import { recordAuditEvent } from '@/server/audit/events'
import { requireAdmin } from '@/server/auth/authorization'
import { purgeAuditEvents } from '@/server/persistence/audit-repository'
import { saveWebSettings } from '@/server/web-settings/store'
import { webSettingsLimits } from '@/shared/contracts/ui-settings'

const retentionMessage = 'Retention must be a whole number between 1 and 3,650 days.'
const retentionInput = z.object({ auditRetentionDays: actionInt(webSettingsLimits.auditRetentionDays) })

const adminLabel = (admin: Awaited<ReturnType<typeof requireAdmin>>) => admin.name || admin.username || admin.id

export const purgeAllAuditEventsAction = async () => {
  const admin = await requireAdmin()
  const purged = purgeAuditEvents()
  recordAuditEvent({
    actorUserId: admin.id,
    actorLabel: adminLabel(admin),
    category: 'audit',
    action: 'audit.purge',
    resourceType: 'audit_log',
    outcome: 'success',
    details: { purged }
  })
  revalidatePath('/security/audit-log')
  return { purged }
}

export const saveAuditRetentionAction = async (days: number) => {
  const { auditRetentionDays } = parseActionInput(
    retentionInput,
    { auditRetentionDays: days },
    { message: retentionMessage, fieldMessages: { auditRetentionDays: retentionMessage } }
  )
  const admin = await requireAdmin()
  const settings = await saveWebSettings({ auditRetentionDays })
  recordAuditEvent({
    actorUserId: admin.id,
    actorLabel: adminLabel(admin),
    category: 'audit',
    action: 'audit.retention.update',
    resourceType: 'audit_log',
    outcome: 'success',
    details: { auditRetentionDays: settings.auditRetentionDays }
  })
  revalidatePath('/security/audit-log')
  return settings
}
