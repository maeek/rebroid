'use server'

import { runSafeAction } from '@/server/actions/safe-action'
import { recordAccountChange, withConfirmationLimit } from '@/server/auth/account-confirmation'
import { getAuthenticatedAccount, getAuthenticatedUser } from '@/server/auth/authorization'
import { assertPasswordMeetsPolicy } from '@/server/auth/password-policy'
import { userService } from '@/server/auth/user'
import { parseActionInput, passwordChangeInputSchema } from '@/server/auth/user-action-inputs'

export const completeRequiredPasswordChangeAction = async (input: { currentPassword: string; newPassword: string }) =>
  runSafeAction(
    async () => {
      const user = await getAuthenticatedUser()
      const { currentPassword, newPassword } = parseActionInput(passwordChangeInputSchema, input)
      // A new password that is refused is no guess of the current one.
      await assertPasswordMeetsPolicy(newPassword)
      const changed = await withConfirmationLimit(user, 'auth.password.change', () =>
        userService.completeRequiredPasswordChange(user.id, currentPassword, newPassword)
      )
      recordAccountChange(user, 'auth.password.change')
      return changed
    },
    {
      fallbackMessage: 'Could not change password.',
      logLabel: 'completeRequiredPasswordChangeAction failed'
    }
  )

export const skipRequiredPasswordChangeAction = async () =>
  runSafeAction(
    async () => {
      const { identity } = await getAuthenticatedAccount()
      return userService.skipRequiredPasswordChange(identity)
    },
    { fallbackMessage: 'Could not skip the password change.', logLabel: 'skipRequiredPasswordChangeAction failed' }
  )
