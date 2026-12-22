import { cache } from 'react'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { PublicActionError } from '@/server/errors/public-action-error'
import { authPageHref, mfaSetupPath, requiredPasswordChangePath } from '@/shared/model/auth-return-path'
import { pagePath } from '@/shared/navigation/path'
import { mfaSetupRequired } from './account-policy'
import { isCurrentAccountSession } from './account-sessions'
import { getServerAuthSession } from './auth'
import { assertPlatformAdmin } from './permission-errors'
import { readAccountSessionIdentity } from './session-identity'
import { userService } from './user'
import type { Route } from 'next'

export { assertPlatformAdmin }

type AuthResponse = 'redirect' | 'api'

const accountUnavailable = async (response: AuthResponse, path: Route): Promise<never> => {
  if (response === 'api') {
    throw new PublicActionError('Sign in to continue.', {
      messageKey: 'errors.auth.signInRequired',
      code: 'unauthenticated',
      status: 401
    })
  }
  // Finishing MFA setup signs the account out, so the setup page never returns anywhere.
  if (path === mfaSetupPath) redirect(mfaSetupPath)
  redirect(authPageHref(path, (await headers()).get('x-console-return-to')))
}

const findAuthenticatedAccount = cache(async () => {
  const session = await getServerAuthSession()
  const identity = readAccountSessionIdentity({ ...session?.user, userId: session?.user?.id })
  if (!identity) return null
  const user = await userService.getUserById(identity.userId)
  if (!user || !isCurrentAccountSession(user, identity)) return null
  return { user, identity }
})

export const getAuthenticatedAccount = async (response: AuthResponse = 'redirect') =>
  (await findAuthenticatedAccount()) ?? accountUnavailable(response, pagePath('/login'))

const getCurrentAccount = cache(async (response: AuthResponse = 'redirect') => {
  const account = await getAuthenticatedAccount(response)
  if (account.user.passwordChangeRequired) return accountUnavailable(response, requiredPasswordChangePath)
  if (mfaSetupRequired(account.user)) return accountUnavailable(response, mfaSetupPath)
  return account
})

/** The account for setting up MFA: signed in and past any required password change, even if MFA is overdue. */
export const getMfaSetupUser = cache(async (response?: AuthResponse) => {
  const { user } = await getAuthenticatedAccount(response)
  if (user.passwordChangeRequired) return accountUnavailable(response ?? 'redirect', requiredPasswordChangePath)
  return user
})

export const getAuthenticatedUser = cache(async () => (await getAuthenticatedAccount()).user)

export const getCurrentUser = cache(async (response?: AuthResponse) => (await getCurrentAccount(response)).user)

export const getCurrentSessionIdentity = async () => (await getCurrentAccount()).identity

export const requireAdmin = async (response?: 'api') => {
  const user = await getCurrentUser(response)
  if (response === 'api') assertPlatformAdmin(user)
  else if (!user.isPlatformAdmin) redirect(pagePath('/machines'))
  return user
}
