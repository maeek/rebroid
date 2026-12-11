'use server'

import { runSafeAction } from '@/server/actions/safe-action'
import { getAuthenticatedAccount, getAuthenticatedUser } from '@/server/auth/authorization'
import { userService } from '@/server/auth/user'
import { parseActionInput, passwordChangeInputSchema } from '@/server/auth/user-action-inputs'

export const completeRequiredPasswordChangeAction = async (input: { currentPassword: string; newPassword: string }) =>
  runSafeAction(
    async () => {
      const user = await getAuthenticatedUser()
      const { currentPassword, newPassword } = parseActionInput(passwordChangeInputSchema, input)
      return userService.completeRequiredPasswordChange(user.id, currentPassword, newPassword)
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
