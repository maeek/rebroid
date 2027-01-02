'use server'

import { runSafeAction } from '@/server/actions/safe-action'
import { recordAccountChange, withConfirmationLimit } from '@/server/auth/account-confirmation'
import { getCurrentUser } from '@/server/auth/authorization'
import { assertPasswordMeetsPolicy } from '@/server/auth/password-policy'
import { userService } from '@/server/auth/user'
import { parseActionInput, passwordChangeInputSchema } from '@/server/auth/user-action-inputs'

export const changeCurrentPasswordAction = async (input: { currentPassword: string; newPassword: string }) =>
  runSafeAction(
    async () => {
      const user = await getCurrentUser()
      const { currentPassword, newPassword } = parseActionInput(passwordChangeInputSchema, input)
      // A new password that is refused is no guess of the current one.
      await assertPasswordMeetsPolicy(newPassword)
      await withConfirmationLimit(user, 'auth.password.change', async () => {
        if (user.passwordChangeRequired)
          await userService.completeRequiredPasswordChange(user.id, currentPassword, newPassword)
        else await userService.changeOwnPassword(user.id, currentPassword, newPassword)
      })
      recordAccountChange(user, 'auth.password.change')
    },
    { fallbackMessage: 'Could not change password.', logLabel: 'changeCurrentPasswordAction failed' }
  )
