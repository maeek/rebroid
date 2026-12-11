'use server'

import { z } from 'zod'
import { runSafeAction } from '@/server/actions/safe-action'
import { getCurrentUser } from '@/server/auth/authorization'
import { userService } from '@/server/auth/user'
import { mfaCodeSchema, parseActionInput, passwordChangeInputSchema } from '@/server/auth/user-action-inputs'

const passwordSchema = passwordChangeInputSchema.shape.currentPassword
const disableInputSchema = z.object({ currentPassword: passwordSchema, code: mfaCodeSchema })

export const beginMfaSetupAction = async (currentPassword: string) =>
  runSafeAction(
    async () => {
      const user = await getCurrentUser()
      return userService.beginMfaSetup(user.id, parseActionInput(passwordSchema, currentPassword))
    },
    {
      fallbackMessage: 'Could not start multi-factor authentication setup.',
      logLabel: 'beginMfaSetupAction failed'
    }
  )

export const confirmMfaSetupAction = async (code: string) =>
  runSafeAction(
    async () => {
      const user = await getCurrentUser()
      return userService.confirmMfaSetup(user.id, parseActionInput(mfaCodeSchema, code))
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
      return userService.disableMfa(user.id, currentPassword, code)
    },
    {
      fallbackMessage: 'Could not disable multi-factor authentication.',
      logLabel: 'disableMfaAction failed'
    }
  )
