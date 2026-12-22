'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { runSafeAction } from '@/server/actions/safe-action'
import { actionInt, parseActionInput } from '@/server/actions/validated-action'
import { auditActorLabel } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'
import { requireAdmin } from '@/server/auth/authorization'
import { purgeAuditEvents } from '@/server/persistence/audit-repository'
import { saveWebSettings } from '@/server/web-settings/store'
import { webSettingsLimits } from '@/shared/contracts/ui-settings'
import { pagePath } from '@/shared/navigation/path'

const retentionMessage = 'Retention must be a whole number between 1 and 3,650 days.'
const retentionInput = z.object({ auditRetentionDays: actionInt(webSettingsLimits.auditRetentionDays) })

export const purgeAllAuditEventsAction = async () =>
  runSafeAction(
    async () => {
      const admin = await requireAdmin()
      const purged = purgeAuditEvents()
      recordAuditEvent({
        actorUserId: admin.id,
        actorLabel: auditActorLabel(admin),
        category: 'audit',
        action: 'audit.purge',
        resourceType: 'audit_log',
        outcome: 'success',
        details: { purged }
      })
      revalidatePath(pagePath('/admin/security/audit-log'))
      return { purged }
    },
    { fallbackMessage: 'Activity logs could not be purged.', logLabel: 'Purge audit events failed' }
  )

export const saveAuditRetentionAction = async (days: number) =>
  runSafeAction(
    async () => {
      const { auditRetentionDays } = parseActionInput(
        retentionInput,
        { auditRetentionDays: days },
        { message: retentionMessage, fieldMessages: { auditRetentionDays: retentionMessage } }
      )
      const admin = await requireAdmin()
      const settings = await saveWebSettings({ auditRetentionDays })
      recordAuditEvent({
        actorUserId: admin.id,
        actorLabel: auditActorLabel(admin),
        category: 'audit',
        action: 'audit.retention.update',
        resourceType: 'audit_log',
        outcome: 'success',
        details: { auditRetentionDays: settings.auditRetentionDays }
      })
      revalidatePath(pagePath('/admin/security/audit-log'))
      return settings
    },
    { fallbackMessage: 'Audit retention could not be saved.', logLabel: 'Save audit retention failed' }
  )
