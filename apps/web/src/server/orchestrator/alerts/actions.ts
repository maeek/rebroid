'use server'

import { saveAlertDestinationSchema, saveAlertRulesSchema } from '@rebroid/core/contracts/alerts'
import { serverAction } from '@/server/actions/server-action'
import { actionId } from '@/server/actions/validated-action'
import { auditActorLabel, type AuditActor } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import { PublicActionError } from '@/server/errors/public-action-error'
import { orchestratorAlertsClient as client } from './client'
import type { AlertDestination } from '@/shared/contracts/alerts'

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

export const saveAlertRulesAction = serverAction({
  access: () => requireActingAdmin(),
  input: saveAlertRulesSchema.shape.rules,
  failure: 'Could not save the alert rules.',
  run: async (rules, admin) => {
    const saved = await client.saveRules({ rules })
    recordAuditEvent({
      actorUserId: admin.id,
      actorLabel: auditActorLabel(admin),
      category: 'settings',
      action: 'settings.alert_rules.update',
      resourceType: 'alert_rules',
      details: { rules }
    })
    return saved.rules
  }
})

/** Adds a destination, or changes the one with this id. Without a target the saved address stays. */
export const saveAlertDestinationAction = serverAction({
  access: () => requireActingAdmin(),
  input: saveAlertDestinationSchema.extend({ id: actionId.nullable() }),
  failure: 'Could not save the destination.',
  run: async ({ id, ...input }, admin) => {
    if (id === null) {
      const created = await client.createDestination(input)
      auditDestination(admin, 'create', created, { enabled: created.enabled, openToAll: created.openToAll })
      return created
    }
    const saved = await client.updateDestination(id, input)
    auditDestination(admin, 'update', saved, {
      enabled: saved.enabled,
      openToAll: saved.openToAll,
      addressChanged: input.target !== undefined
    })
    return saved
  }
})

export const deleteAlertDestinationAction = serverAction({
  access: () => requireActingAdmin(),
  input: actionId,
  failure: 'Could not remove the destination.',
  run: async (id, admin) => {
    const destination = (await client.destinations()).destinations.find(candidate => candidate.id === id)
    if (!destination)
      throw new PublicActionError('The destination no longer exists.', {
        code: 'not_found',
        status: 404,
        messageKey: 'errors.not_found'
      })
    await client.removeDestination(id)
    auditDestination(admin, 'delete', destination)
  }
})

/** Sends a test message. A message that did not arrive is a result, in `problem`, not a failure of the action. */
export const testAlertDestinationAction = serverAction({
  access: () => requireActingAdmin(),
  input: actionId,
  failure: 'Could not send a test message.',
  run: async (id, admin) => {
    const tested = await client.testDestination(id)
    auditDestination(admin, 'test', tested, { arrived: tested.problem === null })
    return tested
  }
})
