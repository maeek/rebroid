'use server'

import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { auditActorLabel } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'
import { getCurrentUser } from '@/server/auth/authorization'
import { currentOperationActor } from '@/server/auth/operation-actor'
import { forbiddenError } from '@/server/auth/permission-errors'
import {
  changeOwnAssistantLimits,
  type OwnAssistantLimitsChange
} from '@/server/persistence/own-assistant-limits-repository'
import { shellRules } from '@/shared/model/settings/access-rules'
import { assistantRuleIds } from '@/shared/model/settings/assistant-rules'
import { unlimitedOwnAssistants } from '@/shared/model/settings/own-assistant-limits'
import { turnedRules } from '../turned-rules'

const changeSchema = z.strictObject({
  assistantRules: z.partialRecord(z.enum(assistantRuleIds), z.boolean()).optional(),
  shell: z.enum(shellRules).optional()
})

/** The person at the browser. Not even an assistant of an administrator can lift the limits that hold for it. */
const requirePerson = async () => {
  if (currentOperationActor())
    throw forbiddenError('API tokens cannot change the limits for AI assistants. Change them in the console.')
  return getCurrentUser('api')
}

/**
 * Saves the given rules on top of a person's limits for their own assistants and answers with all of them, or with null
 * when they limit nothing more.
 */
export const saveOwnAssistantLimitsAction = async (input: OwnAssistantLimitsChange) =>
  runSafeAction(
    async () => {
      const user = await requirePerson()
      const change = parseActionInput(changeSchema, input, { message: 'Check the limits for your AI assistants.' })
      const { before, after } = changeOwnAssistantLimits(user.id, change)
      if (isDeepStrictEqual(before, after)) return after
      const [from, to] = [before ?? unlimitedOwnAssistants, after ?? unlimitedOwnAssistants]
      recordAuditEvent({
        actorUserId: user.id,
        actorLabel: auditActorLabel(user),
        category: 'settings',
        action: after ? 'settings.own_assistant_limits.update' : 'settings.own_assistant_limits.remove',
        resourceType: 'own_assistant_limits',
        resourceId: user.id,
        details: {
          ...turnedRules(from.assistantRules, to.assistantRules),
          ...(from.shell !== to.shell && { shell: to.shell })
        }
      })
      return after
    },
    {
      fallbackMessage: 'Could not save the limits for your AI assistants.',
      logLabel: 'saveOwnAssistantLimitsAction failed'
    }
  )
