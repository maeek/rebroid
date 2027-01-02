'use server'

import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { auditActorLabel } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'
import { assistantNameField, connectAssistant, renewAssistant } from '@/server/auth/assistants'
import { getCurrentSessionIdentity, getCurrentUser } from '@/server/auth/authorization'
import { currentOperationActor } from '@/server/auth/operation-actor'
import { forbiddenError } from '@/server/auth/permission-errors'
import { PublicActionError } from '@/server/errors/public-action-error'
import { changeAssistant, disconnectAssistant, findAssistant } from '@/server/persistence/assistants-repository'
import { shellRules } from '@/shared/model/settings/access-rules'
import { fullAssistantAccess } from '@/shared/model/settings/assistant-access'
import { assistantRuleIds } from '@/shared/model/settings/assistant-rules'
import { turnedRules } from '../turned-rules'
import type { AssistantChange, ConnectAssistantInput } from '@/shared/contracts/assistant'

const changeSchema = z.strictObject({
  name: assistantNameField.optional(),
  assistantRules: z.partialRecord(z.enum(assistantRuleIds), z.boolean()).optional(),
  shell: z.enum(shellRules).optional()
})

/** Only the person at the browser: no token gives itself or another assistant more than it has. */
const requirePerson = async () => {
  if (currentOperationActor())
    throw forbiddenError('API tokens and AI assistants cannot change what assistants may do. Do this in the console.')
  return getCurrentUser('api')
}

const notConnected = () =>
  new PublicActionError('This assistant is not connected any more.', {
    messageKey: 'errors.assistants.notConnected',
    code: 'not_found',
    status: 404
  })

type Person = Awaited<ReturnType<typeof requirePerson>>

const audit = (
  person: Person,
  action: 'connect' | 'renew' | 'update' | 'disconnect',
  { id, name }: { id: string; name: string },
  details: Record<string, unknown> = {}
) =>
  recordAuditEvent({
    actorUserId: person.id,
    actorLabel: auditActorLabel(person),
    category: 'auth',
    action: `auth.assistant.${action}`,
    resourceType: 'assistant',
    resourceId: id,
    resourceLabel: name,
    details
  })

/** Connects an AI assistant. The answer holds its token, which cannot be read again. */
export const connectAssistantAction = async (input: ConnectAssistantInput) =>
  runSafeAction(
    async () => {
      const person = await requirePerson()
      const connected = connectAssistant(await getCurrentSessionIdentity(), input)
      const { access, tool, expiresAt } = connected.assistant
      audit(person, 'connect', connected.assistant, {
        tool,
        expiresAt,
        // Everything that the administrator allows has no list.
        ...(access && {
          allowed: assistantRuleIds.filter(rule => access.assistantRules[rule]),
          shell: access.shell
        })
      })
      return connected
    },
    { fallbackMessage: 'Could not connect the assistant.', logLabel: 'connectAssistantAction failed' }
  )

/** Gives an assistant a new token and ends the one before. */
export const renewAssistantAction = async (id: string, expiryDays: number) =>
  runSafeAction(
    async () => {
      const person = await requirePerson()
      const renewed = renewAssistant(await getCurrentSessionIdentity(), id, expiryDays)
      if (!renewed) throw notConnected()
      audit(person, 'renew', renewed.assistant, { expiresAt: renewed.assistant.expiresAt })
      return renewed
    },
    { fallbackMessage: 'Could not renew the token.', logLabel: 'renewAssistantAction failed' }
  )

/** Saves the name or the given rules on top of what the assistant may do. */
export const changeAssistantAction = async (id: string, input: AssistantChange) =>
  runSafeAction(
    async () => {
      const person = await requirePerson()
      const change = parseActionInput(changeSchema, input, { message: 'Check what the assistant may do.' })
      const changed = changeAssistant(person.id, id, change)
      if (!changed) throw notConnected()
      const { before, after } = changed
      if (isDeepStrictEqual(before, after)) return after
      const [from, to] = [before.access ?? fullAssistantAccess, after.access ?? fullAssistantAccess]
      audit(person, 'update', after, {
        ...(before.name !== after.name && { previousName: before.name }),
        ...turnedRules(from.assistantRules, to.assistantRules),
        ...(from.shell !== to.shell && { shell: to.shell })
      })
      return after
    },
    { fallbackMessage: 'Could not save the assistant.', logLabel: 'changeAssistantAction failed' }
  )

/** Ends the token of an assistant: one's own, or for an administrator that of anybody. */
export const disconnectAssistantAction = async (id: string) =>
  runSafeAction(
    async () => {
      const person = await requirePerson()
      const found = findAssistant(id)
      if (!found || (found.ownerId !== person.id && !person.isPlatformAdmin)) throw notConnected()
      if (disconnectAssistant(id))
        audit(person, 'disconnect', found.assistant, found.ownerId === person.id ? {} : { ownerId: found.ownerId })
      return true
    },
    { fallbackMessage: 'Could not disconnect the assistant.', logLabel: 'disconnectAssistantAction failed' }
  )
