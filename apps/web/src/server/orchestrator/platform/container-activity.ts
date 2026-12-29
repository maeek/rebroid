import { cutText } from '@rebroid/core/text/cut-text'
import 'server-only'
import { z } from 'zod'
import { recordAuditEvent } from '@/server/audit/events'
import { internalOwnerUserId } from '@/server/http/internal-route'
import { readUserDisplayNames } from '@/server/persistence/users-repository'
import { dockerHostId } from './action-input'

const text = (max: number) => z.string().trim().min(1).max(max)

const containerEvent = {
  outcome: z.enum(['succeeded', 'failed', 'uncertain']),
  containerId: z.string().regex(/^[a-f0-9]{64}$/),
  containerName: text(255),
  at: z.iso.datetime({ offset: true })
}

/** Strict, so that a command's arguments or output can never get in. */
const workflowActivity = z.strictObject({
  ...containerEvent,
  action: z.enum(['start', 'stop', 'restart', 'kill', 'exec']),
  exitCode: z.int().optional(),
  userId: internalOwnerUserId,
  /** Workflow names have no limit, and a long one must not lose the entry. */
  workflowName: z.string().transform(name => cutText(name.trim(), 200)),
  runId: text(200)
})

/** An automatic update of a container on any Docker host. */
const automaticUpdateActivity = z.strictObject({
  ...containerEvent,
  action: z.literal('update'),
  hostId: dockerHostId,
  taskName: z.string().transform(name => cutText(name.trim(), 200)),
  result: z.enum(['updated', 'rolled-back', 'failed', 'uncertain'])
})

const containerActivity = z.discriminatedUnion('action', [workflowActivity, automaticUpdateActivity])

type ContainerActivity = z.infer<typeof containerActivity>

export const parseContainerActivity = (body: unknown) => containerActivity.safeParse(body).data ?? null

const actorAndDetailsOf = (activity: ContainerActivity) => {
  if (activity.action === 'update') {
    const { taskName, hostId, result } = activity
    return {
      actorUserId: null,
      actorLabel: taskName,
      actorKind: 'scheduled_task' as const,
      details: { hostId, ...(result === 'updated' ? {} : { failure: result }) }
    }
  }
  const { userId, workflowName, runId, exitCode, outcome } = activity
  return {
    actorUserId: userId,
    actorLabel: readUserDisplayNames([userId]).get(userId) ?? userId,
    details: {
      workflowName,
      workflowRunId: runId,
      ...(exitCode === undefined ? {} : { exitCode }),
      ...(outcome === 'uncertain' ? { failure: 'uncertain' } : {})
    }
  }
}

/** Audits what a workflow did to a container, as done by its owner, or an automatic update, as done by its task. */
export const recordContainerActivity = (activity: ContainerActivity) => {
  recordAuditEvent({
    ...actorAndDetailsOf(activity),
    occurredAt: new Date(activity.at).toISOString(),
    category: 'docker',
    action: `docker.container.${activity.action}`,
    resourceType: 'docker_container',
    resourceId: activity.containerId,
    resourceLabel: activity.containerName,
    outcome: activity.outcome === 'succeeded' ? 'success' : 'failure'
  })
}
