import { auditActorLabel } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'
import { requireAdmin } from '@/server/auth/authorization'
import { requireFeature } from '../features'
import { revalidateOrchestratorPages } from '../shared'
import { askDockerHost } from './docker-hosts'
import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'
import type { DockerResourceRef } from '@/shared/contracts/platform'

export const runAuditedPlatformAction = async <T>({
  action,
  details,
  feature,
  operation,
  response,
  resourceId,
  resourceType
}: {
  action: string
  details?: Record<string, unknown>
  feature?: FeatureFlagKey
  operation: () => Promise<T>
  response?: 'api'
  resourceId?: string
  resourceType: string
}) => {
  const admin = await requireAdmin(response)
  if (feature) await requireFeature(feature, response)
  const result = await operation()
  recordAuditEvent({
    actorUserId: admin.id,
    actorLabel: auditActorLabel(admin),
    category: 'docker',
    action,
    resourceType,
    resourceId,
    details
  })
  revalidateOrchestratorPages()
  return result
}

/** Changes a resource of one Docker host and audits it with the host. */
export const runAuditedDockerHostAction = <T>({
  target,
  details,
  operation,
  ...event
}: {
  action: string
  details?: Record<string, unknown>
  operation: () => Promise<T>
  resourceType: string
  target: DockerResourceRef
}) =>
  runAuditedPlatformAction({
    ...event,
    details: { ...details, hostId: target.hostId },
    operation: () => askDockerHost(target.hostId, operation),
    resourceId: target.id
  })
