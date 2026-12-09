import 'server-only'
import { requireAdmin } from '@/server/auth/authorization'
import { listAuditEvents } from '@/server/persistence/audit-repository'
import { auditActionLabel, auditActorLabel } from '@/shared/model/audit-event-presentation'
import type { PlatformActivityItem } from '@/shared/contracts/platform-operations'

const activityLimit = 8
// Sign-ins dominate the audit log and say nothing about the platform's state, so Overview skips them.
const quietCategories = new Set(['auth'])

export const getPlatformActivity = async (): Promise<PlatformActivityItem[]> => {
  await requireAdmin('api')
  const { events } = listAuditEvents({}, { page: 1, pageSize: 50, sorting: [{ id: 'createdAt', desc: true }] })
  return events
    .filter(event => !quietCategories.has(event.category))
    .slice(0, activityLimit)
    .map(event => ({
      id: event.id,
      action: event.action,
      category: event.category,
      title: auditActionLabel(event.action),
      actor: auditActorLabel(event),
      target: event.resourceLabel?.trim() || null,
      outcome: event.outcome,
      createdAt: event.createdAt
    }))
}
