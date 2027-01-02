import 'server-only'
import { z } from 'zod'
import { auditActorLabel, type AuditActor } from '@/server/audit/actor-label'
import { recordAuditEvent, recordAuditEventNow } from '@/server/audit/events'
import { internalOwnerUserId } from '@/server/http/internal-route'
import { readUserDisplayNames } from '@/server/persistence/users-repository'

export const terminalContainerId = z.string().regex(/^[a-f0-9]{64}$/)

/** Why a terminal was refused or closed. The orchestrator's `TerminalEndReason` has the same list. */
const endReason = z.enum([
  'busy',
  'cleanup_failed',
  'disconnected',
  'failed',
  'feature_off',
  'idle_timeout',
  'limit',
  'not_ready',
  'not_recorded',
  'protocol_error',
  'revoked',
  'runtime_changed',
  'session_timeout',
  'setup_timeout',
  'shell',
  'shell_exited',
  'shutdown',
  'unavailable',
  'unverified',
  'user'
])

/** A terminal that ended for one of these did not work, or may have left its shell behind. */
const failures: ReadonlySet<z.infer<typeof endReason>> = new Set([
  'busy',
  'cleanup_failed',
  'failed',
  'not_ready',
  'shell',
  'user'
])

const terminal = {
  terminalId: z.uuid(),
  userId: internalOwnerUserId,
  /** Only for a container of an agent's host. */
  hostId: z.uuid().optional(),
  containerId: terminalContainerId,
  containerName: z.string().trim().min(1).max(255).optional(),
  containerUser: z
    .string()
    .max(128)
    .regex(/^[\w.:-]+$/)
    .optional(),
  at: z.iso.datetime({ offset: true })
}

/** Strict, so that nothing typed or shown in a terminal can get in. */
const terminalActivity = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('opened'), ...terminal }),
  z.strictObject({ action: z.literal('refused'), ...terminal, reason: endReason }),
  z.strictObject({ action: z.literal('closed'), ...terminal, reason: endReason, durationMs: z.int().min(0) })
])

type TerminalActivity = z.infer<typeof terminalActivity>

export const parseTerminalActivity = (body: unknown) => terminalActivity.safeParse(body).data ?? null

const hasFailed = (activity: TerminalActivity) => {
  if (activity.action === 'opened') return false
  return activity.action === 'refused' || failures.has(activity.reason)
}

/**
 * Audits what happened to a container terminal, as done by the person who opened it. Throws when the write fails: the
 * orchestrator opens no shell without its entry.
 */
export const recordTerminalActivity = (activity: TerminalActivity) => {
  const { action, userId, terminalId, hostId, containerId, containerName, containerUser } = activity
  return recordAuditEventNow({
    actorUserId: userId,
    actorLabel: readUserDisplayNames([userId]).get(userId) ?? userId,
    occurredAt: new Date(activity.at).toISOString(),
    category: 'docker',
    action: action === 'closed' ? 'docker.container.terminal.close' : 'docker.container.terminal.open',
    resourceType: 'docker_container',
    resourceId: containerId,
    resourceLabel: containerName,
    outcome: hasFailed(activity) ? 'failure' : 'success',
    details: {
      terminalId,
      ...(hostId === undefined ? {} : { hostId }),
      ...(containerUser === undefined ? {} : { containerUser }),
      ...(action === 'opened' ? {} : { reason: activity.reason }),
      ...(action === 'closed' ? { durationMs: activity.durationMs } : {})
    }
  })
}

/** Audits an account that asked for a terminal without the right to one. */
export const recordTerminalDenied = (account: AuditActor, containerId: string) =>
  recordAuditEvent({
    actorUserId: account.id,
    actorLabel: auditActorLabel(account),
    category: 'docker',
    action: 'docker.container.terminal.open',
    resourceType: 'docker_container',
    resourceId: containerId,
    outcome: 'failure',
    details: { reason: 'permission' }
  })
