import 'server-only'
import { auditActorLabel, type AuditActor } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'

/** Audits what an account did with a workspace. The orchestrator does not report it. */
export const recordWorkspaceEvent = (
  user: AuditActor,
  action: 'create' | 'start' | 'stop' | 'reset_home' | 'set_idle_limit' | 'delete' | 'open' | 'download',
  workspace: { id: string; name?: string },
  details?: Record<string, unknown>
) =>
  recordAuditEvent({
    actorUserId: user.id,
    actorLabel: auditActorLabel(user),
    category: 'container_workspace',
    action: `container_workspace.${action}`,
    resourceType: 'container_workspace',
    resourceId: workspace.id,
    resourceLabel: workspace.name,
    details
  })

/** Audits what an administrator did with a template. */
export const recordTemplateEvent = (
  user: AuditActor,
  action: 'create' | 'update' | 'delete',
  template: { id: string; name: string },
  details?: Record<string, unknown>
) =>
  recordAuditEvent({
    actorUserId: user.id,
    actorLabel: auditActorLabel(user),
    category: 'container_workspace',
    action: `container_workspace_template.${action}`,
    resourceType: 'container_workspace_template',
    resourceId: template.id,
    resourceLabel: template.name,
    details
  })
