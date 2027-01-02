import { cutText } from '@rebroid/core/text/cut-text'
import 'server-only'
import { z } from 'zod'
import { recordAuditEvent } from '@/server/audit/events'
import { internalOwnerUserId } from '@/server/http/internal-route'
import { readUserDisplayNames } from '@/server/persistence/users-repository'

const text = (max: number) => z.string().trim().min(1).max(max)

/** Strict, so that a command's arguments or output can never get in. */
const containerActivity = z.strictObject({
  action: z.enum(['start', 'stop', 'restart', 'kill', 'pause', 'unpause', 'exec']),
  outcome: z.enum(['succeeded', 'failed', 'uncertain']),
  exitCode: z.int().optional(),
  /** The Docker host behind an agent. Left out for Rebroid's own. */
  hostId: text(128).optional(),
  containerId: z.string().regex(/^[a-f0-9]{64}$/),
  containerName: text(255),
  userId: internalOwnerUserId,
  /** Workflow names have no limit, and a long one must not lose the entry. */
  workflowName: z.string().transform(name => cutText(name.trim(), 200)),
  runId: text(200),
  at: z.iso.datetime({ offset: true })
})

type ContainerActivity = z.infer<typeof containerActivity>

export const parseContainerActivity = (body: unknown) => containerActivity.safeParse(body).data ?? null

/** Audits what a workflow did to a container, as done by the workflow's owner. */
export const recordContainerActivity = (activity: ContainerActivity) => {
  const { action, outcome, exitCode, userId } = activity
  recordAuditEvent({
    actorUserId: userId,
    actorLabel: readUserDisplayNames([userId]).get(userId) ?? userId,
    occurredAt: new Date(activity.at).toISOString(),
    category: 'docker',
    action: `docker.container.${action}`,
    resourceType: 'docker_container',
    resourceId: activity.containerId,
    resourceLabel: activity.containerName,
    outcome: outcome === 'succeeded' ? 'success' : 'failure',
    details: {
      workflowName: activity.workflowName,
      workflowRunId: activity.runId,
      ...(activity.hostId !== undefined && { hostId: activity.hostId }),
      ...(exitCode === undefined ? {} : { exitCode }),
      ...(outcome === 'uncertain' ? { failure: 'uncertain' } : {})
    }
  })
}
