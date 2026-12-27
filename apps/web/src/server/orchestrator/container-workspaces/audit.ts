import 'server-only'
import { auditActorLabel, type AuditActor } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'

/** Audits what an account did with a workspace. The orchestrator does not report it. */
export const recordWorkspaceEvent = (
  user: AuditActor,
  action:
    | 'create'
    | 'start'
    | 'stop'
    | 'reset_home'
    | 'set_idle_limit'
    | 'set_color'
    | 'delete'
    | 'open'
    | 'download'
    | 'upload',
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

/** Audits what an administrator did with an image registry. A query in its link may hold a key, so it is left out. */
export const recordRegistryEvent = (
  user: AuditActor,
  action: 'create' | 'update' | 'delete',
  registry: { id: string; name: string; url: string; images: number }
) => {
  const { origin, pathname } = new URL(registry.url)
  return recordAuditEvent({
    actorUserId: user.id,
    actorLabel: auditActorLabel(user),
    category: 'container_workspace',
    action: `container_workspace_registry.${action}`,
    resourceType: 'container_workspace_registry',
    resourceId: registry.id,
    resourceLabel: registry.name,
    details: { link: `${origin}${pathname}`, images: registry.images }
  })
}
