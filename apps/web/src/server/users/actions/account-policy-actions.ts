'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { locales } from '@/i18n/locales'
import { runSafeAction } from '@/server/actions/safe-action'
import { actionInt, parseActionInput } from '@/server/actions/validated-action'
import { auditActorLabel } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'
import { requireAdmin } from '@/server/auth/authorization'
import { readUsersFile } from '@/server/auth/user-store'
import { PublicActionError } from '@/server/errors/public-action-error'
import { updateAccountPolicy } from '@/server/persistence/account-policy-repository'
import { revokeAllAccountSessions } from '@/server/persistence/account-sessions-repository'
import { createViewerRevocationJob, finishViewerRevocation } from '@/server/users/viewer-revocation-job'
import { getWebSettings, saveWebSettings } from '@/server/web-settings/store'
import {
  accountPolicyInputOf,
  accountPolicyInputSchema,
  defaultAccountPolicy,
  nextMfaRequiredSince
} from '@/shared/model/settings/account-policy'
import { passwordMinimumLengthLimits } from '@/shared/model/settings/password-minimum-length'
import type { AccountPolicy } from '@/shared/model/settings/account-policy'

const policyInputSchema = accountPolicyInputSchema.extend({
  passwordMinimumLength: actionInt(passwordMinimumLengthLimits),
  defaultLocale: z.enum(locales)
})

const savePolicy = async (input: AccountPolicy, action: 'update' | 'reset'): Promise<AccountPolicy> => {
  const admin = await requireAdmin('api')
  const { passwordMinimumLength, defaultLocale, ...policy } = parseActionInput(policyInputSchema, input, {
    message: 'Check the account policy values.'
  })
  const { groups } = await readUsersFile()
  const unknownGroup = policy.defaultGroupIds.find(id => !groups.some(group => group.id === id))
  if (unknownGroup) {
    throw new PublicActionError('A default group no longer exists. Reload and try again.', {
      messageKey: 'errors.accounts.defaultGroupMissing',
      code: 'validation',
      status: 422
    })
  }
  const now = Date.now()
  const saved = updateAccountPolicy(current => ({
    ...policy,
    defaultGroupIds: [...new Set(policy.defaultGroupIds)],
    mfaRequiredSince: nextMfaRequiredSince(current, policy.mfaRequirement, now)
  }))
  const settings = await saveWebSettings({ passwordMinimumLength, defaultLocale })
  const savedPolicy = {
    ...accountPolicyInputOf(saved),
    passwordMinimumLength: settings.passwordMinimumLength,
    defaultLocale: settings.defaultLocale
  }
  recordAuditEvent({
    actorUserId: admin.id,
    actorLabel: auditActorLabel(admin),
    category: 'settings',
    action: `settings.account_policy.${action}`,
    resourceType: 'account_policy',
    details: savedPolicy
  })
  // Signed-out pages fall back to the default language.
  revalidatePath('/', 'layout')
  return savedPolicy
}

export const saveAccountPolicyAction = async (input: AccountPolicy) =>
  runSafeAction(() => savePolicy(input, 'update'), {
    fallbackMessage: 'Could not save the account policy.',
    logLabel: 'saveAccountPolicyAction failed'
  })

export const restoreAccountPolicyDefaultsAction = async () =>
  runSafeAction(
    async () => {
      // The default language is an instance setting the admin chose, so a reset keeps what is stored.
      const { defaultLocale } = await getWebSettings()
      return savePolicy(
        {
          ...defaultAccountPolicy,
          passwordMinimumLength: passwordMinimumLengthLimits.default,
          defaultLocale
        },
        'reset'
      )
    },
    { fallbackMessage: 'Could not restore the account policy.', logLabel: 'restoreAccountPolicyDefaultsAction failed' }
  )

export const signOutEveryoneAction = async () =>
  runSafeAction(
    async requestId => {
      const admin = await requireAdmin('api')
      const { users } = await readUsersFile()
      const revocation = createViewerRevocationJob(
        users.map(user => user.id),
        requestId
      )
      const count = revokeAllAccountSessions(revocation)
      const viewerRevocation = (await finishViewerRevocation(revocation)) ? 'complete' : 'pending'
      recordAuditEvent({
        actorUserId: admin.id,
        actorLabel: auditActorLabel(admin),
        category: 'auth',
        action: 'auth.sessions.revoke_all',
        details: { count, viewerRevocation }
      })
      return { count }
    },
    { fallbackMessage: 'Could not sign everyone out.', logLabel: 'signOutEveryoneAction failed' }
  )
