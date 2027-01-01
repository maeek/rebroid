import { alertLimits } from '@rebroid/core/contracts/alert-values'
import 'server-only'
import { recordAuditEvent } from '@/server/audit/events'
import { currentOperationActor } from '@/server/auth/operation-actor'
import { assertPermission } from '@/server/auth/permission-errors'
import { PublicActionError } from '@/server/errors/public-action-error'
import { getCurrentUserContext } from '../current-user'
import { orchestratorAlertsClient as client } from './client'
import { countMessage } from './message-limit'
import type { AlertDestination, SendAlertMessage } from '@/shared/contracts/alerts'

/** Messages that workflows and tokens of an account send to the destinations for alerts. */

const sender = async () => {
  const user = await getCurrentUserContext('api')
  assertPermission(user.permissions, 'automations:run', 'You do not have permission to send messages.')
  return user
}

/** Where the account can send messages: for others than administrators, the destinations that are open to all. */
export const readMessageDestinations = async () => {
  const { isPlatformAdmin } = await sender()
  const { destinations } = await client.destinations()
  return destinations.filter(({ enabled, openToAll }) => enabled && (isPlatformAdmin || openToAll))
}

/** A message that nothing answered may still have arrived, which its status says. */
const undelivered = ({ name, problem }: AlertDestination) => {
  if (problem?.code === 'unreachable')
    return new PublicActionError(`${name} did not answer. The message may not have arrived.`, {
      code: 'upstream_error',
      status: 502
    })
  const reason = problem?.status ? ` with status ${problem.status}` : ''
  return new PublicActionError(
    problem?.code === 'refused'
      ? `${name} refused the message${reason}. An administrator can check its address.`
      : `The saved address of ${name} cannot be read. An administrator has to enter it again.`,
    { code: 'conflict', status: 409 }
  )
}

export const sendMessage = async (destinationId: string, message: SendAlertMessage) => {
  const { ownerUserId, isPlatformAdmin } = await sender()
  countMessage(ownerUserId, destinationId, currentOperationActor())
  // A message of a workflow says which one sent it, unless it has a title of its own.
  const title = message.title || currentOperationActor()?.workflow?.workflowName.slice(0, alertLimits.messageTitle)
  const destination = await client.sendMessage(destinationId, {
    ...message,
    ...(title && { title }),
    administrator: isPlatformAdmin
  })
  recordAuditEvent({
    actorUserId: ownerUserId,
    actorLabel: ownerUserId,
    category: 'settings',
    action: 'settings.alert_destination.message',
    resourceType: 'alert_destination',
    resourceId: destination.id,
    resourceLabel: destination.name,
    // What a message says can be private.
    details: { type: destination.type, arrived: destination.problem === null }
  })
  if (destination.problem) {
    // The orchestrator answered, but a message that was refused or never sent changed nothing.
    const changes = currentOperationActor()?.changes
    if (changes && destination.problem.code !== 'unreachable') changes.made = false
    throw undelivered(destination)
  }
  return destination
}
