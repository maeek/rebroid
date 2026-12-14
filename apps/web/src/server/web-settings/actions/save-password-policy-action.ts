'use server'

import { z } from 'zod'
import { runSafeAction } from '@/server/actions/safe-action'
import { actionInt, parseActionInput } from '@/server/actions/validated-action'
import { auditActorLabel } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'
import { requireAdmin } from '@/server/auth/authorization'
import {
  passwordMinimumLengthError,
  passwordMinimumLengthLimits
} from '@/shared/model/settings/password-minimum-length'
import { saveWebSettings } from '../store'

const passwordPolicyInput = z.strictObject({ passwordMinimumLength: actionInt(passwordMinimumLengthLimits) })

export const savePasswordPolicyAction = async (policy: { passwordMinimumLength: number }) =>
  runSafeAction(
    async () => {
      const input = parseActionInput(passwordPolicyInput, policy, {
        message: passwordMinimumLengthError,
        fieldMessages: { passwordMinimumLength: passwordMinimumLengthError }
      })
      const admin = await requireAdmin()
      const saved = await saveWebSettings(input)
      recordAuditEvent({
        actorUserId: admin.id,
        actorLabel: auditActorLabel(admin),
        category: 'settings',
        action: 'settings.web.update',
        resourceType: 'web_settings',
        details: { passwordMinimumLength: saved.passwordMinimumLength }
      })
      return { passwordMinimumLength: saved.passwordMinimumLength }
    },
    { fallbackMessage: 'Could not save the password policy.', logLabel: 'savePasswordPolicyAction failed' }
  )
