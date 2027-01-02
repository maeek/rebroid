import 'server-only'
import { z } from 'zod'
import { recordAuditEvent } from '@/server/audit/events'
import { PublicActionError } from '@/server/errors/public-action-error'
import { clientAddressFromHeaders } from '@/server/http/client-address'
import { writeLocaleCookie } from '@/server/preferences/locale-cookie'
import { endAccountSession, startAccountSession } from './account-sessions'
import { clearLoginAccountAttempts, consumeLoginAttempt } from './login-security'
import { clearSessionCookie, readSessionCookie, writeSessionCookie } from './session-cookie'
import { userService } from './user'
import type { Locale } from '@/i18n/locales'
import type { SignInResult } from '@/shared/contracts/sign-in'

const credentialsSchema = z.object({
  username: z.string().trim().min(1).max(128),
  password: z
    .string()
    .min(1)
    .max(128)
    .refine(value => Buffer.byteLength(value, 'utf8') <= 512),
  code: z.string().trim().max(32).optional()
})

const invalidCredentials = () =>
  new PublicActionError('The username or password is incorrect.', {
    messageKey: 'errors.auth.invalidCredentials',
    code: 'unauthenticated',
    status: 401
  })

/**
 * Signs the browser in to an account that has proven who it is. Every way to sign in ends here, whatever the proof was.
 * Returns false when the account changed since.
 */
const openSession = async (user: { id: string; sessionVersion: number; locale: Locale }, headers: Headers) => {
  const token = startAccountSession(user, headers.get('user-agent'))?.token
  if (!token) return false
  await writeSessionCookie(token)
  // The login page and other pre-auth screens use the account's language from now on in this browser.
  await writeLocaleCookie(user.locale)
  return true
}

/** Signs in, or says that the account also needs a code. The same refusal hides which part was wrong. */
export const signInWithPassword = async (input: unknown, headers: Headers): Promise<SignInResult> => {
  const parsed = credentialsSchema.safeParse(input)
  if (!parsed.success) throw invalidCredentials()
  const { username, password, code } = parsed.data
  const audit = (action: string, outcome: 'success' | 'failure', user?: { id: string; name: string } | null) =>
    recordAuditEvent({
      actorUserId: user?.id,
      actorLabel: user?.name || username,
      category: 'auth',
      action,
      outcome,
      details: { username }
    })

  const attempt = consumeLoginAttempt(username, clientAddressFromHeaders(headers))
  if (!attempt.allowed) {
    audit('auth.login.lockout', 'failure')
    throw invalidCredentials()
  }
  const user = await userService.authenticate(username, password, code)
  if (user && 'codeLocked' in user) {
    audit('auth.login.lockout', 'failure', user)
    throw invalidCredentials()
  }
  if (user?.codeRequired) {
    // The attempts stay counted: the right password must not allow more guesses of the code.
    audit('auth.primary_credentials.success', 'success', user)
    return { codeRequired: true }
  }
  if (!user || !(await openSession(user, headers))) {
    audit('auth.login.failure', 'failure', user)
    throw invalidCredentials()
  }
  clearLoginAccountAttempts(attempt.accountKey)
  audit('auth.login.success', 'success', user)
  return { codeRequired: false, passwordChangeRequired: user.passwordChangeRequired }
}

export const signOut = async () => {
  endAccountSession(await readSessionCookie())
  await clearSessionCookie()
  return null
}
