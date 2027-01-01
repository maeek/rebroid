'use server'

import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { auditActorLabel } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'
import { requireAdmin } from '@/server/auth/authorization'
import { changeAccessRules, type AccessRulesChange } from '@/server/persistence/access-rules-repository'
import { accessRulesSchema, type AccessRules } from '@/shared/model/settings/access-rules'
import { assistantRuleIds } from '@/shared/model/settings/assistant-rules'
import { turnedRules } from '../turned-rules'

const changeSchema = accessRulesSchema.partial().extend({
  assistantRules: z.partialRecord(z.enum(assistantRuleIds), z.boolean()).optional()
})

/** What is different now. */
const changesBetween = (before: AccessRules, after: AccessRules) => {
  const { assistantRules, ...fields } = after
  return {
    ...Object.fromEntries(
      Object.entries(fields).filter(([key, value]) => !isDeepStrictEqual(value, before[key as keyof AccessRules]))
    ),
    ...turnedRules(before.assistantRules, assistantRules)
  }
}

/**
 * Saves the given fields, and of the rules for assistants only those that are given. What stays out is kept: two pages
 * and a dialog change these separately, and so do several administrators.
 */
export const saveAccessRulesAction = async (input: AccessRulesChange) =>
  runSafeAction(
    async () => {
      const admin = await requireAdmin('api')
      const change = parseActionInput(changeSchema, input, { message: 'Check the access rules.' })
      const { before, after } = changeAccessRules(change)
      recordAuditEvent({
        actorUserId: admin.id,
        actorLabel: auditActorLabel(admin),
        category: 'settings',
        action: 'settings.access_rules.update',
        resourceType: 'access_rules',
        details: changesBetween(before, after)
      })
      return after
    },
    { fallbackMessage: 'Could not save the access rules.', logLabel: 'saveAccessRulesAction failed' }
  )
