'use server'

import { z } from 'zod'
import { runSafeAction } from '@/server/actions/safe-action'
import { recordAccountChange, withConfirmationLimit } from '@/server/auth/account-confirmation'
import { mfaLocked } from '@/server/auth/account-policy'
import { getCurrentUser, getMfaSetupUser } from '@/server/auth/authorization'
import { userService } from '@/server/auth/user'
import { mfaCodeSchema, parseActionInput, passwordChangeInputSchema } from '@/server/auth/user-action-inputs'
import { PublicActionError } from '@/server/errors/public-action-error'

const passwordSchema = passwordChangeInputSchema.shape.currentPassword
const disableInputSchema = z.object({ currentPassword: passwordSchema, code: mfaCodeSchema })

export const beginMfaSetupAction = async (currentPassword: string) =>
  runSafeAction(
    async () => {
      const user = await getMfaSetupUser('api')
      const password = parseActionInput(passwordSchema, currentPassword)
      return withConfirmationLimit(user, 'auth.mfa.enable', () => userService.beginMfaSetup(user.id, password))
    },
    {
      fallbackMessage: 'Could not start multi-factor authentication setup.',
      logLabel: 'beginMfaSetupAction failed'
    }
  )

export const confirmMfaSetupAction = async (code: string) =>
  runSafeAction(
    async () => {
      const user = await getMfaSetupUser('api')
      const enabled = await userService.confirmMfaSetup(user.id, parseActionInput(mfaCodeSchema, code))
      recordAccountChange(user, 'auth.mfa.enable')
      return enabled
    },
    {
      fallbackMessage: 'Could not enable multi-factor authentication.',
      logLabel: 'confirmMfaSetupAction failed'
    }
  )

export const disableMfaAction = async (input: { currentPassword: string; code: string }) =>
  runSafeAction(
    async () => {
      const user = await getCurrentUser()
      const { currentPassword, code } = parseActionInput(disableInputSchema, input)
      if (mfaLocked(user)) {
        throw new PublicActionError('Your administrator requires multi-factor authentication.', {
          messageKey: 'errors.auth.mfaRequiredByAdmin',
          code: 'forbidden',
          status: 403
        })
      }
      await withConfirmationLimit(user, 'auth.mfa.disable', () =>
        userService.disableMfa(user.id, currentPassword, code)
      )
      recordAccountChange(user, 'auth.mfa.disable')
    },
    {
      fallbackMessage: 'Could not disable multi-factor authentication.',
      logLabel: 'disableMfaAction failed'
    }
  )
