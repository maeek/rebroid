'use server'

import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { auditActorLabel } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'
import { requireAdmin } from '@/server/auth/authorization'
import { writeAccessRules } from '@/server/persistence/access-rules-repository'
import { accessRulesSchema, type AccessRules } from '@/shared/model/settings/access-rules'

export const saveAccessRulesAction = async (input: AccessRules) =>
  runSafeAction(
    async () => {
      const admin = await requireAdmin('api')
      const rules = parseActionInput(accessRulesSchema, input, { message: 'Check the access rules.' })
      writeAccessRules(rules)
      recordAuditEvent({
        actorUserId: admin.id,
        actorLabel: auditActorLabel(admin),
        category: 'settings',
        action: 'settings.access_rules.update',
        resourceType: 'access_rules',
        details: rules
      })
      return rules
    },
    { fallbackMessage: 'Could not save the access rules.', logLabel: 'saveAccessRulesAction failed' }
  )
