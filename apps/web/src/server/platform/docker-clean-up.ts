import {
  dockerCleanUpPreviewSchema,
  dockerCleanUpRunSchema,
  dockerCleanUpSettingsSchema,
  runDockerCleanUpSchema,
  updateDockerCleanUpSettingsSchema
} from '@rebroid/core/contracts/docker-clean-up'
import 'server-only'
import { parseActionInput } from '@/server/actions/validated-action'
import { auditActorLabel } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import { PublicActionError } from '@/server/errors/public-action-error'
import { requireFeature } from '@/server/orchestrator/features'
import { startedBy } from '@/server/orchestrator/jobs/client'
import { dockerHostId } from '@/server/orchestrator/platform/action-input'
import { askDockerHost } from '@/server/orchestrator/platform/docker-hosts'
import { runAuditedPlatformAction } from '@/server/orchestrator/platform/platform-audit'
import { request } from '@/server/orchestrator/request'

const settingsPath = '/platform/docker/clean-up/settings'
const pathOf = (hostId: string) => `/platform/docker/hosts/${hostId}/clean-up`
/** Every stopped container and unused image is looked at on its own. */
const previewTimeoutMs = 45_000

const requireDockerAdmin = async () => {
  const admin = await requireActingAdmin('api')
  await requireFeature('feature.docker', 'api')
  return admin
}

export const readCleanUpSettings = async () => {
  await requireDockerAdmin()
  return request(settingsPath, undefined, dockerCleanUpSettingsSchema)
}

export const saveCleanUpSettings = async (input: unknown) => {
  const admin = await requireDockerAdmin()
  const parsed = updateDockerCleanUpSettingsSchema.safeParse(input)
  if (!parsed.success)
    throw new PublicActionError('Check what a clean-up removes.', { code: 'validation', status: 400 })
  const result = await request(
    settingsPath,
    { method: 'PUT', body: JSON.stringify(parsed.data) },
    dockerCleanUpSettingsSchema
  )
  recordAuditEvent({
    actorUserId: admin.id,
    actorLabel: auditActorLabel(admin),
    category: 'settings',
    action: 'settings.docker_clean_up.update',
    resourceType: 'docker_clean_up_settings',
    details: parsed.data
  })
  return result
}

export const previewCleanUp = async (host: string, signal?: AbortSignal) => {
  await requireDockerAdmin()
  const hostId = parseActionInput(dockerHostId, host)
  return askDockerHost(hostId, () =>
    request(`${pathOf(hostId)}/preview`, { signal, timeoutMs: previewTimeoutMs }, dockerCleanUpPreviewSchema)
  )
}

/** The last one that a person started on this host. */
export const readCleanUpRun = async (host: string) => {
  await requireDockerAdmin()
  return request(`${pathOf(parseActionInput(dockerHostId, host))}/run`, undefined, dockerCleanUpRunSchema)
}

/** Starts it in the background. Only what the person confirmed is removed. */
export const startCleanUp = async (host: string, input: unknown) => {
  await requireDockerAdmin()
  const hostId = parseActionInput(dockerHostId, host)
  const parsed = runDockerCleanUpSchema.safeParse(input)
  if (!parsed.success) throw new PublicActionError('Check what to remove.', { code: 'validation', status: 400 })
  const { containers, networks, images, volumes, buildCache } = parsed.data
  return runAuditedPlatformAction({
    action: 'docker.clean_up',
    feature: 'feature.docker',
    response: 'api',
    resourceType: 'docker_engine',
    details: {
      hostId,
      containers: containers.length,
      networks: networks.length,
      images: images.length,
      volumes: volumes.length,
      buildCache
    },
    operation: adminId =>
      askDockerHost(hostId, () =>
        request(
          `${pathOf(hostId)}/run`,
          { method: 'POST', body: JSON.stringify(parsed.data), headers: startedBy(adminId) },
          dockerCleanUpRunSchema
        )
      )
  })
}
