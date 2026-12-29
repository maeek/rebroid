'use server'

import { saveAlertDestinationSchema, saveAlertRulesSchema } from '@rebroid/core/contracts/alerts'
import { runSafeAction } from '@/server/actions/safe-action'
import { actionId, parseActionInput } from '@/server/actions/validated-action'
import { auditActorLabel, type AuditActor } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'
import { requireAdmin } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'
import { orchestratorAlertsClient as client } from './client'
import type { AlertDestination, AlertRule, SaveAlertDestination } from '@/shared/contracts/alerts'

/** Names the destination and its kind. Its address is a secret and never goes into the log. */
const auditDestination = (
  admin: AuditActor,
  action: 'create' | 'update' | 'delete' | 'test',
  { id, name, type }: AlertDestination,
  details?: Record<string, unknown>
) =>
  recordAuditEvent({
    actorUserId: admin.id,
    actorLabel: auditActorLabel(admin),
    category: 'settings',
    action: `settings.alert_destination.${action}`,
    resourceType: 'alert_destination',
    resourceId: id,
    resourceLabel: name,
    details: { type, ...details }
  })

export const saveAlertRulesAction = async (rules: AlertRule[]) =>
  runSafeAction(
    async () => {
      const admin = await requireAdmin()
      const input = parseActionInput(saveAlertRulesSchema, { rules })
      const saved = await client.saveRules(input)
      recordAuditEvent({
        actorUserId: admin.id,
        actorLabel: auditActorLabel(admin),
        category: 'settings',
        action: 'settings.alert_rules.update',
        resourceType: 'alert_rules',
        details: { rules: input.rules }
      })
      return saved.rules
    },
    { fallbackMessage: 'Could not save the alert rules.' }
  )

/** Adds a destination, or changes the one with this id. Without a target the saved address stays. */
export const saveAlertDestinationAction = async (id: string | null, request: SaveAlertDestination) =>
  runSafeAction(
    async () => {
      const admin = await requireAdmin()
      const input = parseActionInput(saveAlertDestinationSchema, request)
      if (id === null) {
        const created = await client.createDestination(input)
        auditDestination(admin, 'create', created, { enabled: created.enabled })
        return created
      }
      const saved = await client.updateDestination(parseActionInput(actionId, id), input)
      auditDestination(admin, 'update', saved, { enabled: saved.enabled, addressChanged: input.target !== undefined })
      return saved
    },
    { fallbackMessage: 'Could not save the destination.' }
  )

const requireDestination = async (id: string) => {
  const destinationId = parseActionInput(actionId, id)
  const found = (await client.destinations()).destinations.find(destination => destination.id === destinationId)
  if (found) return found
  throw new PublicActionError('The destination no longer exists.', {
    code: 'not_found',
    status: 404,
    messageKey: 'errors.not_found'
  })
}

export const deleteAlertDestinationAction = async (id: string) =>
  runSafeAction(
    async () => {
      const admin = await requireAdmin()
      const destination = await requireDestination(id)
      await client.removeDestination(destination.id)
      auditDestination(admin, 'delete', destination)
    },
    { fallbackMessage: 'Could not remove the destination.' }
  )

/** Sends a test message. A message that did not arrive is a result, in `problem`, not a failure of the action. */
export const testAlertDestinationAction = async (id: string) =>
  runSafeAction(
    async () => {
      const admin = await requireAdmin()
      const tested = await client.testDestination(parseActionInput(actionId, id))
      auditDestination(admin, 'test', tested, { arrived: tested.problem === null })
      return tested
    },
    { fallbackMessage: 'Could not send a test message.' }
  )
