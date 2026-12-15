import { startAccountSession } from '@/server/auth/account-sessions'
import { userService } from '@/server/auth/user'
import type { AdministratorMutation } from '@/server/auth/user-store'

export const createTestSessionIdentity = (user: { id: string; sessionVersion: number }) => {
  const identity = startAccountSession(user, 'Test browser')
  if (!identity) throw new Error('Could not create test session.')
  return identity
}

export const completeTestAdministratorSetup = async (): Promise<AdministratorMutation> => {
  const admin = await userService.completeRequiredPasswordChange(
    'admin',
    'initial-admin-password',
    'replacement-admin-password'
  )
  return {
    identity: createTestSessionIdentity(admin),
    requestId: 'test-request'
  }
}
