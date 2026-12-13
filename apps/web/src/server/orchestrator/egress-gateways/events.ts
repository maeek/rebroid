import 'server-only'
import { z } from 'zod'
import { recordAuditEvent } from '@/server/audit/events'

const containerIdSchema = z.string().regex(/^[a-f0-9]{12,64}$/)

const containerReplaced = z.strictObject({
  type: z.literal('container-replaced'),
  gatewayId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  gatewayName: z.string().trim().min(1).max(64),
  previousContainerId: containerIdSchema,
  containerId: containerIdSchema,
  at: z.iso.datetime({ offset: true })
})

export type EgressGatewayEvent = z.infer<typeof containerReplaced>

export const parseEgressGatewayEvent = (body: unknown) => {
  const parsed = containerReplaced.safeParse(body)
  return parsed.success ? parsed.data : null
}

/** Audits that the container behind a gateway's name was replaced, as the orchestrator observed it. */
export const recordEgressGatewayEvent = ({
  gatewayId,
  gatewayName,
  previousContainerId,
  containerId,
  at
}: EgressGatewayEvent) =>
  recordAuditEvent({
    actorUserId: null,
    actorLabel: 'Orchestrator',
    category: 'network',
    action: 'egress_gateway.container_replaced',
    resourceType: 'egress_gateway',
    resourceId: gatewayId,
    resourceLabel: gatewayName,
    outcome: 'success',
    details: { previousContainerId, containerId, at }
  })
