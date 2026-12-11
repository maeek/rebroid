'use server'

import { runSafeAction } from '@/server/actions/safe-action'
import { getCurrentUser } from '@/server/auth/authorization'
import { userService } from '@/server/auth/user'
import { parseActionInput, passwordChangeInputSchema } from '@/server/auth/user-action-inputs'

export const changeCurrentPasswordAction = async (input: { currentPassword: string; newPassword: string }) =>
  runSafeAction(
    async () => {
      const user = await getCurrentUser()
      const { currentPassword, newPassword } = parseActionInput(passwordChangeInputSchema, input)
      if (user.passwordChangeRequired) {
        await userService.completeRequiredPasswordChange(user.id, currentPassword, newPassword)
        return
      }

      await userService.changeOwnPassword(user.id, currentPassword, newPassword)
    },
    { fallbackMessage: 'Could not change password.', logLabel: 'changeCurrentPasswordAction failed' }
  )
