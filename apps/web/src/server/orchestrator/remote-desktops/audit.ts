import 'server-only'
import { auditActorLabel, type AuditActor } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'

/** Audits what an account did with a remote desktop. A sign-in to the computer is never part of it. */
export const recordRemoteDesktopEvent = (
  user: AuditActor,
  action: 'create' | 'update' | 'delete' | 'open' | 'trust' | 'download' | 'upload',
  desktop: { id: string; name: string },
  details?: Record<string, unknown>
) =>
  recordAuditEvent({
    actorUserId: user.id,
    actorLabel: auditActorLabel(user),
    category: 'remote_desktop',
    action: `remote_desktop.${action}`,
    resourceType: 'remote_desktop',
    resourceId: desktop.id,
    resourceLabel: desktop.name,
    details
  })
