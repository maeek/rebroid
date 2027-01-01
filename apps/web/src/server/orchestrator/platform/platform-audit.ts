import { serverAction } from '@/server/actions/server-action'
import { auditActorLabel, type AuditActor } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import { requireFeature } from '../features'
import { revalidateOrchestratorPages } from '../shared'
import { askDockerHost } from './docker-hosts'
import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'
import type { DockerResourceRef } from '@/shared/contracts/platform'
import type { z } from 'zod'

interface PlatformChange<T> {
  action: string
  details?: Record<string, unknown>
  operation: (adminId: string) => Promise<T>
  resourceId?: string
  resourceType: string
}

/** Makes a change for an administrator who was let in already, and audits it when it worked. */
export const auditedPlatformChange = async <T>(admin: AuditActor, { operation, ...event }: PlatformChange<T>) => {
  const result = await operation(admin.id)
  recordAuditEvent({ actorUserId: admin.id, actorLabel: auditActorLabel(admin), category: 'docker', ...event })
  revalidateOrchestratorPages()
  return result
}

export const runAuditedPlatformAction = async <T>({
  feature,
  response,
  ...change
}: PlatformChange<T> & { feature?: FeatureFlagKey; response?: 'api' }) => {
  const admin = await requireActingAdmin(response)
  if (feature) await requireFeature(feature, response)
  return auditedPlatformChange(admin, change)
}

type DockerHostChange<T> = Omit<PlatformChange<T>, 'resourceId'> & { target: DockerResourceRef }

/** Like `auditedPlatformChange`, for a resource of one Docker host. The audit log names the host. */
export const auditedDockerHostChange = <T>(
  admin: AuditActor,
  { target, details, operation, ...event }: DockerHostChange<T>
) =>
  auditedPlatformChange(admin, {
    ...event,
    details: { ...details, hostId: target.hostId },
    operation: adminId => askDockerHost(target.hostId, () => operation(adminId)),
    resourceId: target.id
  })

/** Changes a resource of one Docker host and audits it with the host. */
export const runAuditedDockerHostAction = async <T>(change: DockerHostChange<T>) =>
  auditedDockerHostChange(await requireActingAdmin(), change)

/** A Server Action with which an administrator changes a resource of one Docker host. The audit log names the host. */
export const dockerHostAction = <Input extends z.ZodType<DockerResourceRef>, Result>({
  input,
  failure,
  action,
  resourceType,
  details,
  operation
}: {
  input: Input
  failure: string
  action: string
  resourceType: 'docker_container' | 'docker_image' | 'docker_network' | 'docker_volume'
  /** What the audit log says besides the host. */
  details?: (input: z.output<Input>) => Record<string, unknown>
  operation: (input: z.output<Input>, adminId: string) => Promise<Result>
}) =>
  serverAction({
    access: () => requireActingAdmin(),
    input,
    failure,
    run: (target, admin) =>
      auditedDockerHostChange(admin, {
        action,
        resourceType,
        target,
        details: details?.(target),
        operation: adminId => operation(target, adminId)
      })
  })
